/**
 * Export size estimates. Sample pages are rendered at two low resolutions and
 * compressed; the file size is fitted as bytes = a · pixels^k and extrapolated
 * to the export resolution. Values are approximate ("≈").
 */
import { renderArea } from '../export';
import type { ProjectSettings } from '../model';

export type EstimateFormat = 'png' | 'jpeg';

/** One sample: compressed bytes at two pixel counts. */
export interface SizeSample {
  low: { pixels: number; bytes: number };
  high: { pixels: number; bytes: number };
}

/** The fitted curve through two samples (k kept between 0.5 and 1). */
export function fitSample(s: SizeSample): { a: number; k: number } {
  const ratio = Math.log(s.high.pixels / s.low.pixels);
  let k = ratio > 0 ? Math.log(Math.max(1, s.high.bytes) / Math.max(1, s.low.bytes)) / ratio : 1;
  if (!Number.isFinite(k)) k = 1;
  k = Math.min(1, Math.max(0.5, k));
  return { a: s.high.bytes / Math.pow(s.high.pixels, k), k };
}

export function bytesAt(s: SizeSample, pixels: number): number {
  const { a, k } = fitSample(s);
  return a * Math.pow(pixels, k);
}

/** Pixels in one exported page. */
export function pagePixels(settings: ProjectSettings, dpi: number, bleed: boolean): number {
  const area = renderArea(settings, dpi, bleed);
  return area.width * area.height;
}

/** Average estimated bytes per page from the samples, times the page count. */
export function estimateImages(samples: readonly SizeSample[], pages: number, pixels: number): number {
  if (!samples.length || !pages) return 0;
  const avg = samples.reduce((n, s) => n + bytesAt(s, pixels), 0) / samples.length;
  return Math.round(avg * pages);
}

/** PDF and CBZ add a little per page (objects, ZIP headers) and per file. */
export const PDF_OVERHEAD = { file: 4 * 1024, page: 600 };
export const CBZ_OVERHEAD = { file: 2 * 1024, page: 120 };
/** project.json deflates to about this share of its size inside a .cbpm. */
export const JSON_DEFLATE_RATIO = 0.18;

export function cbpmEstimate(weight: { json: number; images: number; fonts: number }): number {
  return Math.round(weight.json * JSON_DEFLATE_RATIO + weight.images + weight.fonts + 1024);
}

/** Which pages to sample: up to `count`, spread evenly through the comic. */
export function samplePages<T>(pages: readonly T[], count = 4): T[] {
  if (pages.length <= count) return [...pages];
  return Array.from({ length: count }, (_, i) => pages[Math.round((i * (pages.length - 1)) / (count - 1))]!);
}
