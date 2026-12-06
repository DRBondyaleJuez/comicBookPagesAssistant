import type { Adjustment } from '@core/model';
import { applyAdjustments } from '@core/imaging';

/** Runs an adjustment stack with the CPU reference implementation (Worker or main thread). */
export async function cpuRender(
  source: ImageBitmap,
  width: number,
  height: number,
  adjustments: readonly Adjustment[],
  scale: number,
): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  const out = applyAdjustments({ width, height, data: pixels.data }, adjustments, scale);
  pixels.data.set(out.data);
  ctx.putImageData(pixels, 0, 0);
  return canvas.transferToImageBitmap();
}
