import { fadeGradient } from '@core/fill';
import type { ImageFade, ImageFill, Rect } from '@core/model';
import { canvasGradient } from './gradient';

/** Keeps only the part of the layer the fade lets show; `frame` is what the image fills. */
export function applyFade(layer: CanvasRenderingContext2D, fade: ImageFade, frame: Rect) {
  layer.globalAlpha = 1;
  layer.globalCompositeOperation = 'destination-in';
  layer.fillStyle = canvasGradient(layer, fadeGradient(fade), frame);
  // Past the frame the gradient holds its end values, so its edges stay crisp under the clip.
  layer.fillRect(frame.x - frame.width, frame.y - frame.height, frame.width * 3, frame.height * 3);
}

interface Entry {
  source: CanvasImageSource;
  fill: ImageFill;
  width: number;
  height: number;
  sx: number;
  sy: number;
  canvas: HTMLCanvasElement;
}

/** Transparent border around a cached layer, device px, so its edges don't blend with nothing. */
const PAD = 2;
const MAX_ENTRIES = 24;
/** Frames zoomed in past this many pixels are masked as they are drawn instead. */
const MAX_PIXELS = 12_000_000;

/**
 * Faded images ready to draw, one per target. A copy is good while the decoded
 * image (asset and adjustments), the framing, the fade and the zoom are the
 * same, so panning and redrawing around it cost one drawImage.
 */
export class FadeCache {
  private readonly entries = new Map<string, Entry>();

  /** Draws the faded image covering `frame`; false when it is too big to keep. */
  draw(
    ctx: CanvasRenderingContext2D,
    targetId: string,
    source: CanvasImageSource,
    fill: ImageFill,
    frame: Rect,
    paint: (layer: CanvasRenderingContext2D) => void,
  ): boolean {
    const t = ctx.getTransform();
    const sx = Math.hypot(t.a, t.b);
    const sy = Math.hypot(t.c, t.d);
    const width = Math.ceil(frame.width * sx) + PAD * 2;
    const height = Math.ceil(frame.height * sy) + PAD * 2;
    if (!sx || !sy || width * height > MAX_PIXELS) return false;
    let entry = this.entries.get(targetId);
    const fresh =
      entry &&
      entry.source === source &&
      entry.fill === fill &&
      entry.width === frame.width &&
      entry.height === frame.height &&
      Math.abs(entry.sx - sx) < 1e-6 &&
      Math.abs(entry.sy - sy) < 1e-6;
    if (!entry || !fresh) {
      const canvas = entry?.canvas ?? document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const layer = canvas.getContext('2d')!;
      layer.setTransform(sx, 0, 0, sy, PAD - frame.x * sx, PAD - frame.y * sy);
      paint(layer);
      entry = { source, fill, width: frame.width, height: frame.height, sx, sy, canvas };
    }
    // Most recently used last; the oldest goes first.
    this.entries.delete(targetId);
    this.entries.set(targetId, entry);
    if (this.entries.size > MAX_ENTRIES) {
      const [oldest, gone] = this.entries.entries().next().value!;
      gone.canvas.width = gone.canvas.height = 0;
      this.entries.delete(oldest);
    }
    ctx.drawImage(entry.canvas, frame.x - PAD / sx, frame.y - PAD / sy, width / sx, height / sy);
    return true;
  }

  clear() {
    for (const { canvas } of this.entries.values()) canvas.width = canvas.height = 0;
    this.entries.clear();
  }
}
