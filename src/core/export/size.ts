/**
 * Sizes of page renders: the area drawn, its pixel size at a DPI, and the
 * tiles it is drawn in. Browsers cap canvas size, so big renders are drawn
 * tile by tile into one output canvas, and renders over the cap are refused
 * with the highest DPI that fits.
 */
import { bleedRect, MM_PER_INCH, type ProjectSettings, type Rect } from '../model';

/** Largest canvas side most browsers accept (px). */
export const MAX_CANVAS_SIDE = 16384;
/** Largest canvas area most browsers accept (px²); Chrome's limit. */
export const MAX_CANVAS_AREA = 268_435_456;
/** Side of the tiles a page is drawn in (px). */
export const TILE_SIZE = 4096;

export interface RenderArea {
  /** What is drawn, in page mm (the trim, or the trim with the bleed). */
  rect: Rect;
  /** Output size in pixels. */
  width: number;
  height: number;
  /** Pixels per mm. */
  scale: number;
}

/** The area a page render covers and its size at `dpi`. */
export function renderArea(settings: ProjectSettings, dpi: number, includeBleed: boolean): RenderArea {
  const rect = includeBleed
    ? bleedRect(settings)
    : { x: 0, y: 0, width: settings.width, height: settings.height };
  const scale = dpi / MM_PER_INCH;
  return {
    rect,
    width: Math.max(1, Math.round(rect.width * scale)),
    height: Math.max(1, Math.round(rect.height * scale)),
    scale,
  };
}

/** Whether a canvas of this size can be created. */
export function canvasFits(width: number, height: number): boolean {
  return width <= MAX_CANVAS_SIDE && height <= MAX_CANVAS_SIDE && width * height <= MAX_CANVAS_AREA;
}

/** The highest whole DPI whose render still fits in one canvas. */
export function maxDpi(settings: ProjectSettings, includeBleed: boolean): number {
  const one = renderArea(settings, MM_PER_INCH, includeBleed).rect;
  const bySide = (MAX_CANVAS_SIDE * MM_PER_INCH) / Math.max(one.width, one.height);
  const byArea = Math.sqrt(MAX_CANVAS_AREA / (one.width * one.height)) * MM_PER_INCH;
  let dpi = Math.floor(Math.min(bySide, byArea));
  // Rounding can push the pixel size just over; step down until it fits.
  while (dpi > 1) {
    const a = renderArea(settings, dpi, includeBleed);
    if (canvasFits(a.width, a.height)) break;
    dpi--;
  }
  return dpi;
}

export interface Tile {
  /** Position and size in output pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Splits an output size into tiles of at most `size` px, row by row. */
export function tiles(width: number, height: number, size = TILE_SIZE): Tile[] {
  const out: Tile[] = [];
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      out.push({ x, y, width: Math.min(size, width - x), height: Math.min(size, height - y) });
    }
  }
  return out;
}
