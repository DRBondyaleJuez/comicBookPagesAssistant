import { applyFade, type FadeCache } from './fade';
import { paintLayer } from './gradient';
import type { Adjustment, AssetId, AssetRef, ImageFill, Rect } from '@core/model';
import { placeImage } from '@core/geometry';
import { activeAdjustments } from '@core/imaging';
import { ByteLru, LEVEL_MAX, bitmapBytes, pickLevel } from '@core/perf';
import { getImagingPipeline, type ImagingPipeline } from '@services/imaging';

/** Resolves an asset hash to a URL of its bytes. */
export type ImageUrlResolver = (hash: string) => Promise<string | undefined>;

/** Longest side of the copy kept for drawing on screen (exports keep the full image). */
export const SCREEN_IMAGE_MAX = LEVEL_MAX;

/** Memory decoded images may use on screen before the least recently used go. */
export const SCREEN_IMAGE_BUDGET = 384 * 1024 * 1024;

export interface ImageLoaderOptions {
  /** Longest side kept (px); bigger images are downsampled. Infinity keeps them whole. */
  maxSize?: number;
  /**
   * Decode the detail level the screen needs (halving steps down to 256 px)
   * instead of always the largest. For the interactive canvas.
   */
  levels?: boolean;
  /** Memory budget for decoded images (bytes). */
  maxBytes?: number;
  pipeline?: ImagingPipeline;
}

/** What an image is drawn at: its pixel size, and how many device pixels long it shows. */
export interface ImageNeed {
  width: number;
  height: number;
  shownPx?: number;
}

export interface ImageCacheStats {
  images: number;
  bytes: number;
  maxBytes: number;
  evicted: number;
}

/**
 * Decodes asset images for drawing. Big images are kept downsampled so
 * panning and zooming stay smooth; with `levels`, only the detail the screen
 * needs is decoded. Decoded images live in a memory-capped LRU cache: images
 * used since the last `newGeneration()` (the page being drawn) are never
 * evicted, the rest go oldest first.
 */
export class ImageLoader {
  private readonly cache: ByteLru<string, ImageBitmap>;
  /** Decoded levels per hash, for stand-ins while another level loads. */
  private readonly byHash = new Map<string, Set<number>>();
  private readonly loading = new Set<string>();
  private readonly failed = new Set<string>();
  /** Keys used in the current generation. */
  private used = new Set<string>();
  private evicted = 0;
  private disposed = false;
  /** Loads and adjustment renders still running. */
  private pending = new Set<Promise<unknown>>();
  private readonly maxSize: number;
  private readonly levels: boolean;
  private readonly pipeline: ImagingPipeline;

  constructor(
    private readonly resolveUrl: ImageUrlResolver,
    private readonly onLoad: (hash: string) => void,
    options: ImageLoaderOptions = {},
  ) {
    this.maxSize = options.maxSize ?? SCREEN_IMAGE_MAX;
    this.levels = options.levels ?? false;
    this.pipeline = options.pipeline ?? getImagingPipeline();
    this.cache = new ByteLru<string, ImageBitmap>(
      options.maxBytes ?? SCREEN_IMAGE_BUDGET,
      (b) => bitmapBytes(b.width, b.height),
      (key, bitmap) => {
        const [hash, level] = splitKey(key);
        const set = this.byHash.get(hash);
        set?.delete(level);
        if (set && !set.size) this.byHash.delete(hash);
        bitmap.close();
        this.evicted++;
      },
    );
  }

  /** Starts a new page or frame: only images used from now on are protected from eviction. */
  newGeneration() {
    this.used = new Set();
  }

  stats(): ImageCacheStats {
    return {
      images: this.cache.size,
      bytes: this.cache.bytes,
      maxBytes: this.cache.maxBytes,
      evicted: this.evicted,
    };
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p)).catch(() => {});
    return p;
  }

  /** Resolves once every image asked for so far has loaded (or failed), adjusted copies included. */
  async idle(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  /**
   * The image with its adjustments applied at screen resolution. While the
   * adjusted copy renders, the plain image stands in for it.
   */
  getAdjusted(
    hash: string,
    adjustments: readonly Adjustment[],
    assetWidth: number,
    need?: ImageNeed,
  ): CanvasImageSource | null {
    const source = this.get(hash, need);
    if (!source || !(source instanceof ImageBitmap) || !activeAdjustments(adjustments).length) return source;
    const request = {
      hash,
      source,
      adjustments,
      width: source.width,
      height: source.height,
      sourceWidth: assetWidth,
    };
    const ready = this.pipeline.peek(request);
    if (ready) return ready;
    this.track(this.pipeline.render(request))
      .then(() => {
        if (!this.disposed) this.onLoad(hash);
      })
      .catch(() => {
        // Could not adjust: keep showing the plain image.
      });
    return source;
  }

  /** The longest side to decode for this need. */
  private levelFor(need?: ImageNeed): number {
    if (!need) return this.maxSize;
    const long = Math.max(need.width, need.height);
    if (!this.levels || need.shownPx === undefined || !Number.isFinite(this.maxSize)) {
      return Math.min(long, this.maxSize);
    }
    return pickLevel(long, need.shownPx, this.maxSize);
  }

  /**
   * The decoded image, or null while it loads (or if it cannot be read).
   * While the level asked for loads, another decoded level stands in.
   */
  get(hash: string, need?: ImageNeed): CanvasImageSource | null {
    if (this.failed.has(hash)) return null;
    const level = this.levelFor(need);
    const key = `${hash}@${level}`;
    this.used.add(key);
    const hit = this.cache.get(key);
    if (hit) return hit;
    if (!this.loading.has(key)) {
      this.loading.add(key);
      void this.track(this.load(hash, level, key));
    }
    // Stand in with the closest decoded level, larger ones first.
    const levels = [...(this.byHash.get(hash) ?? [])].sort(
      (a, b) => Math.abs(a - level) - Math.abs(b - level),
    );
    for (const l of levels) {
      const other = this.cache.peek(`${hash}@${l}`);
      if (other) {
        this.used.add(`${hash}@${l}`);
        return other;
      }
    }
    return null;
  }

  private async load(hash: string, level: number, key: string) {
    try {
      const url = await this.resolveUrl(hash);
      if (!url) {
        this.failed.add(hash);
        return;
      }
      const blob = await (await fetch(url)).blob();
      // Straight alpha, so the imaging pipeline gets the original colors.
      let bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none' });
      const long = Math.max(bitmap.width, bitmap.height);
      if (long > level) {
        const s = level / long;
        const small = await createImageBitmap(blob, {
          resizeWidth: Math.max(1, Math.round(bitmap.width * s)),
          resizeHeight: Math.max(1, Math.round(bitmap.height * s)),
          resizeQuality: s < 0.5 ? 'medium' : 'high',
          premultiplyAlpha: 'none',
        });
        bitmap.close();
        bitmap = small;
      }
      if (this.disposed) {
        bitmap.close();
        return;
      }
      let set = this.byHash.get(hash);
      if (!set) this.byHash.set(hash, (set = new Set()));
      set.add(level);
      this.cache.set(key, bitmap, (k) => this.used.has(k));
      this.onLoad(hash);
    } catch {
      // Unreadable: the frame keeps showing the placeholder.
      this.failed.add(hash);
    } finally {
      this.loading.delete(key);
    }
  }

  dispose() {
    this.disposed = true;
    this.cache.clear();
    this.byHash.clear();
  }
}

function splitKey(key: string): [string, number] {
  const at = key.lastIndexOf('@');
  return [key.slice(0, at), Number(key.slice(at + 1))];
}

/** What drawing code needs to paint image fills. */
export interface ImageResolver {
  /** Pixel size and data of an asset, from the project. */
  asset(assetId: AssetId): AssetRef | null;
  /**
   * The decoded image (adjusted when adjustments are given), or null while it
   * loads. `shownPx` is how many device pixels long it is drawn, so the canvas
   * can decode only the detail it needs.
   */
  source(assetId: AssetId, adjustments?: readonly Adjustment[], shownPx?: number): CanvasImageSource | null;
  /** The fill to draw for a target id, so a live crop shows before it is committed. */
  fill(targetId: string, fill: ImageFill): ImageFill;
  /** Keeps faded images between redraws (the editor); exports mask them as they draw. */
  fades?: FadeCache;
}

export const IMAGE_PLACEHOLDER = '#b9b2a6';

/** How faint the parts of an image outside its frame are in crop mode. */
const GHOST_ALPHA = 0.38;

type Native = CanvasRenderingContext2D;

/** Device pixels the longest side of a placed image covers under the current transform. */
function shownLength(ctx: Native, placed: { width: number; height: number }): number {
  const t = ctx.getTransform();
  return Math.max(placed.width, placed.height) * (Math.hypot(t.a, t.b) || 1);
}
/** The canvas context behind a Konva context. */
export const nativeContext = (ctx: { _context: unknown }) => ctx._context as Native;

/**
 * Paints an image fill into the current clip of `ctx`, covering `frame` as
 * its transform says, with its fade. Shows a placeholder until the image is
 * decoded. `ghost` draws the whole image faintly, without the fade (crop mode).
 */
export function paintImageFill(
  ctx: Native,
  images: ImageResolver | undefined,
  targetId: string,
  base: ImageFill,
  frame: Rect,
  ghost = false,
) {
  const fill = images?.fill(targetId, base) ?? base;
  const asset = images?.asset(fill.assetId);
  const shownPx = asset ? shownLength(ctx, placeImage(fill, asset, frame)) : undefined;
  const source = asset ? images?.source(fill.assetId, fill.adjustments, shownPx) : null;
  ctx.save();
  if (!asset || !source) {
    ctx.fillStyle = IMAGE_PLACEHOLDER;
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
    ctx.restore();
    return;
  }
  ctx.globalAlpha *= fill.opacity * (ghost ? GHOST_ALPHA : 1);
  if (fill.blendMode !== 'normal') ctx.globalCompositeOperation = fill.blendMode as GlobalCompositeOperation;
  const place = placeImage(fill, asset, frame);
  const { fade } = fill;
  if (!fade || ghost) drawPlaced(ctx, source, place);
  else {
    const paint = (layer: Native) => {
      layer.save();
      drawPlaced(layer, source, place);
      layer.restore();
      applyFade(layer, fade, frame);
    };
    if (!images?.fades?.draw(ctx, targetId, source, fill, frame, paint)) paintLayer(ctx, frame, paint);
  }
  ctx.restore();
}

function drawPlaced(ctx: Native, source: CanvasImageSource, p: ReturnType<typeof placeImage>) {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(p.cx, p.cy);
  ctx.rotate((p.rotation * Math.PI) / 180);
  ctx.scale(p.flipX ? -1 : 1, p.flipY ? -1 : 1);
  ctx.drawImage(source, -p.width / 2, -p.height / 2, p.width, p.height);
}
