import type { Adjustment, AssetId, AssetRef, ImageFill, Rect } from '@core/model';
import { placeImage } from '@core/geometry';
import { activeAdjustments } from '@core/imaging';
import { getImagingPipeline, type ImagingPipeline } from '@services/imaging';

/** Resolves an asset hash to a URL of its bytes. */
export type ImageUrlResolver = (hash: string) => Promise<string | undefined>;

/** Longest side of the copy kept for drawing on screen (exports keep the full image). */
export const SCREEN_IMAGE_MAX = 2560;

/**
 * Decodes asset images for the canvas, once per hash. Big images are kept as
 * a downsampled bitmap so panning and zooming stay smooth.
 */
export interface ImageLoaderOptions {
  /** Longest side kept (px); bigger images are downsampled. Infinity keeps them whole. */
  maxSize?: number;
  pipeline?: ImagingPipeline;
}

export class ImageLoader {
  private entries = new Map<string, { source: ImageBitmap | null }>();
  private disposed = false;
  /** Loads and adjustment renders still running. */
  private pending = new Set<Promise<unknown>>();
  private readonly maxSize: number;
  private readonly pipeline: ImagingPipeline;

  constructor(
    private readonly resolveUrl: ImageUrlResolver,
    private readonly onLoad: (hash: string) => void,
    options: ImageLoaderOptions = {},
  ) {
    this.maxSize = options.maxSize ?? SCREEN_IMAGE_MAX;
    this.pipeline = options.pipeline ?? getImagingPipeline();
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
  ): CanvasImageSource | null {
    const source = this.get(hash);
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

  /** The decoded image, or null while it loads (or if it cannot be read). */
  get(hash: string): CanvasImageSource | null {
    let entry = this.entries.get(hash);
    if (!entry) {
      entry = { source: null };
      this.entries.set(hash, entry);
      void this.track(this.load(hash, entry));
    }
    return entry.source;
  }

  private async load(hash: string, entry: { source: ImageBitmap | null }) {
    try {
      const url = await this.resolveUrl(hash);
      if (!url) return;
      const blob = await (await fetch(url)).blob();
      // Straight alpha, so the imaging pipeline gets the original colors.
      let bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none' });
      const long = Math.max(bitmap.width, bitmap.height);
      if (long > this.maxSize) {
        const s = this.maxSize / long;
        const small = await createImageBitmap(blob, {
          resizeWidth: Math.max(1, Math.round(bitmap.width * s)),
          resizeHeight: Math.max(1, Math.round(bitmap.height * s)),
          resizeQuality: 'high',
          premultiplyAlpha: 'none',
        });
        bitmap.close();
        bitmap = small;
      }
      if (this.disposed) {
        bitmap.close();
        return;
      }
      entry.source = bitmap;
      this.onLoad(hash);
    } catch {
      // Unreadable: the frame keeps showing the placeholder.
    }
  }

  dispose() {
    this.disposed = true;
    for (const entry of this.entries.values()) entry.source?.close();
    this.entries.clear();
  }
}

/** What drawing code needs to paint image fills. */
export interface ImageResolver {
  /** Pixel size and data of an asset, from the project. */
  asset(assetId: AssetId): AssetRef | null;
  /** The decoded image (adjusted when adjustments are given), or null while it loads. */
  source(assetId: AssetId, adjustments?: readonly Adjustment[]): CanvasImageSource | null;
  /** The fill to draw for a target id, so a live crop shows before it is committed. */
  fill(targetId: string, fill: ImageFill): ImageFill;
}

export const IMAGE_PLACEHOLDER = '#b9b2a6';

type Native = CanvasRenderingContext2D;
/** The canvas context behind a Konva context. */
export const nativeContext = (ctx: { _context: unknown }) => ctx._context as Native;

/**
 * Paints an image fill into the current clip of `ctx`, covering `frame` as
 * its transform says. Shows a placeholder until the image is decoded.
 */
export function paintImageFill(
  ctx: Native,
  images: ImageResolver | undefined,
  targetId: string,
  base: ImageFill,
  frame: Rect,
  alpha = 1,
) {
  const fill = images?.fill(targetId, base) ?? base;
  const asset = images?.asset(fill.assetId);
  const source = asset ? images?.source(fill.assetId, fill.adjustments) : null;
  ctx.save();
  if (!asset || !source) {
    ctx.fillStyle = IMAGE_PLACEHOLDER;
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
    ctx.restore();
    return;
  }
  const p = placeImage(fill, asset, frame);
  ctx.globalAlpha *= fill.opacity * alpha;
  if (fill.blendMode !== 'normal') ctx.globalCompositeOperation = fill.blendMode as GlobalCompositeOperation;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(p.cx, p.cy);
  ctx.rotate((p.rotation * Math.PI) / 180);
  ctx.scale(p.flipX ? -1 : 1, p.flipY ? -1 : 1);
  ctx.drawImage(source, -p.width / 2, -p.height / 2, p.width, p.height);
  ctx.restore();
}
