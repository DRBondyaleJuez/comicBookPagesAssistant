import type { AssetId, AssetRef, ImageFill, Rect } from '@core/model';
import { placeImage } from '@core/geometry';

/** Resolves an asset hash to a URL of its bytes. */
export type ImageUrlResolver = (hash: string) => Promise<string | undefined>;

/** Longest side of the copy kept for drawing on screen; export uses the full image. */
export const SCREEN_IMAGE_MAX = 2560;

/**
 * Decodes asset images for the canvas, once per hash. Big images are kept as
 * a downsampled bitmap so panning and zooming stay smooth.
 */
export class ImageLoader {
  private entries = new Map<string, { source: ImageBitmap | null }>();
  private disposed = false;

  constructor(
    private readonly resolveUrl: ImageUrlResolver,
    private readonly onLoad: (hash: string) => void,
  ) {}

  /** The decoded image, or null while it loads (or if it cannot be read). */
  get(hash: string): CanvasImageSource | null {
    let entry = this.entries.get(hash);
    if (!entry) {
      entry = { source: null };
      this.entries.set(hash, entry);
      void this.load(hash, entry);
    }
    return entry.source;
  }

  private async load(hash: string, entry: { source: ImageBitmap | null }) {
    try {
      const url = await this.resolveUrl(hash);
      if (!url) return;
      const blob = await (await fetch(url)).blob();
      let bitmap = await createImageBitmap(blob);
      const long = Math.max(bitmap.width, bitmap.height);
      if (long > SCREEN_IMAGE_MAX) {
        const s = SCREEN_IMAGE_MAX / long;
        const small = await createImageBitmap(blob, {
          resizeWidth: Math.max(1, Math.round(bitmap.width * s)),
          resizeHeight: Math.max(1, Math.round(bitmap.height * s)),
          resizeQuality: 'high',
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
  /** The decoded image, or null while it loads. */
  source(assetId: AssetId): CanvasImageSource | null;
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
  const source = asset ? images?.source(fill.assetId) : null;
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
