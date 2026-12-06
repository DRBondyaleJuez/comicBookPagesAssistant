import { LUMA } from './color';
import type { PixelImage } from './cpu';

export interface Histogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  /** Pixels counted (transparent pixels are skipped). */
  total: number;
}

/** 256-bin RGB and luma histograms; samples every `step`-th pixel. */
export function histogram(img: PixelImage, step = 1): Histogram {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  let total = 0;
  const d = img.data;
  const stride = Math.max(1, Math.floor(step)) * 4;
  for (let i = 0; i < d.length; i += stride) {
    if (d[i + 3]! === 0) continue;
    const R = d[i]!;
    const G = d[i + 1]!;
    const B = d[i + 2]!;
    r[R]!++;
    g[G]!++;
    b[B]!++;
    luma[Math.min(255, Math.round(R * LUMA[0] + G * LUMA[1] + B * LUMA[2]))]!++;
    total++;
  }
  return { r, g, b, luma, total };
}

/**
 * An SVG path ("M … Z") drawing one channel in a width × height box, scaled so
 * the tallest bin (ignoring the two extremes, which often spike) fits.
 */
export function histogramPath(bins: Uint32Array, width: number, height: number, peak?: number): string {
  let max = peak ?? 0;
  if (peak === undefined) for (let i = 1; i < 255; i++) max = Math.max(max, bins[i]!);
  max = Math.max(max, 1);
  const parts = [`M0 ${height}`];
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * width;
    const y = height - Math.min(1, bins[i]! / max) * height;
    parts.push(`L${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  parts.push(`L${width} ${height}Z`);
  return parts.join('');
}

/** The tallest inner bin across channels, so several channels share one scale. */
export function histogramPeak(h: Histogram): number {
  let max = 1;
  for (const bins of [h.r, h.g, h.b, h.luma]) for (let i = 1; i < 255; i++) max = Math.max(max, bins[i]!);
  return max;
}
