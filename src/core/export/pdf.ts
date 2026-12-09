/**
 * Layout of a print PDF: sheet sizes in points, the trim and bleed boxes,
 * where each page image goes, crop marks and chapter bookmarks. Pure, so it
 * can be tested without a PDF library. Coordinates have their origin at the
 * bottom left, as in PDF.
 */
import { spreadGroups } from '../layout/spreads';
import { mmToPt, type ProjectSettings } from '../model';

export interface PdfBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfImagePlacement {
  /** Index of the page in the exported list. */
  page: number;
  /** Where the page image is drawn (it covers the trim, or the trim and bleed). */
  box: PdfBox;
  /** Part of the image that shows (spreads drop the bleed at the fold), or null for all of it. */
  clip: PdfBox | null;
}

export interface PdfSheet {
  width: number;
  height: number;
  trimBox: PdfBox;
  bleedBox: PdfBox;
  images: PdfImagePlacement[];
  /** Crop and fold marks as lines [x1, y1, x2, y2]. */
  marks: [number, number, number, number][];
}

export interface PdfOutlineItem {
  title: string;
  sheet: number;
}

export interface PdfLayout {
  sheets: PdfSheet[];
  outline: PdfOutlineItem[];
}

export interface PdfLayoutInput {
  settings: Pick<ProjectSettings, 'width' | 'height' | 'bleed'> & { firstPageAlone?: boolean };
  includeBleed: boolean;
  cropMarks: boolean;
  spreads: boolean;
  direction: 'ltr' | 'rtl';
  pageCount: number;
  /** Chapters in the export, by the index of their first page. */
  chapters: { title: string; firstPage: number }[];
}

/** Gap between the trim (or bleed) and a crop mark, its length, and the margin beyond it (mm). */
export const MARK_GAP = 2;
export const MARK_LENGTH = 6;
const MARK_MARGIN = 1;

/** Line width of crop marks (pt). */
export const MARK_WIDTH = 0.25;

export function pdfLayout(input: PdfLayoutInput): PdfLayout {
  const { settings, includeBleed, cropMarks, spreads, direction, pageCount } = input;
  const bleed = includeBleed ? settings.bleed : 0;
  const markOffset = bleed + MARK_GAP;
  const margin = cropMarks ? markOffset + MARK_LENGTH + MARK_MARGIN : bleed;
  const w = settings.width;
  const h = settings.height;
  const pt = mmToPt;

  // Which pages share a sheet: facing pages as the project pairs them (the first may be alone).
  const groups: number[][] =
    spreads && pageCount > 1
      ? spreadGroups(pageCount, settings.firstPageAlone ?? true)
      : Array.from({ length: pageCount }, (_, i) => [i]);

  const sheets = groups.map((group): PdfSheet => {
    const count = group.length;
    const sheetW = count * w + 2 * margin;
    const sheetH = h + 2 * margin;
    const trim = { x: margin, y: margin, width: count * w, height: h };
    const bleedBox = {
      x: trim.x - bleed,
      y: trim.y - bleed,
      width: trim.width + 2 * bleed,
      height: trim.height + 2 * bleed,
    };
    // In right-to-left books the earlier page of a pair is on the right.
    const order = count === 2 && direction === 'rtl' ? [group[1]!, group[0]!] : group;
    const images = order.map((page, slot): PdfImagePlacement => {
      const left = trim.x + slot * w;
      const box = { x: left - bleed, y: trim.y - bleed, width: w + 2 * bleed, height: h + 2 * bleed };
      let clip: PdfBox | null = null;
      if (count === 2 && bleed > 0) {
        // Keep the outer bleed; cut the page at the fold.
        clip =
          slot === 0
            ? { x: box.x, y: box.y, width: w + bleed, height: box.height }
            : { x: left, y: box.y, width: w + bleed, height: box.height };
      }
      return { page, box, clip };
    });

    const marks: [number, number, number, number][] = [];
    if (cropMarks) {
      const x1 = trim.x;
      const x2 = trim.x + trim.width;
      const y1 = trim.y;
      const y2 = trim.y + trim.height;
      for (const x of [x1, x2]) {
        const out = x === x1 ? -1 : 1;
        for (const y of [y1, y2]) {
          const up = y === y1 ? -1 : 1;
          // Horizontal mark beside the corner, vertical mark above or below it.
          marks.push([x + out * markOffset, y, x + out * (markOffset + MARK_LENGTH), y]);
          marks.push([x, y + up * markOffset, x, y + up * (markOffset + MARK_LENGTH)]);
        }
      }
      if (count === 2) {
        const fold = trim.x + w;
        marks.push([fold, y1 - markOffset, fold, y1 - markOffset - MARK_LENGTH]);
        marks.push([fold, y2 + markOffset, fold, y2 + markOffset + MARK_LENGTH]);
      }
    }

    const toPt = (b: PdfBox): PdfBox => ({
      x: pt(b.x),
      y: pt(b.y),
      width: pt(b.width),
      height: pt(b.height),
    });
    return {
      width: pt(sheetW),
      height: pt(sheetH),
      trimBox: toPt(trim),
      bleedBox: toPt(bleedBox),
      images: images.map((i) => ({ page: i.page, box: toPt(i.box), clip: i.clip && toPt(i.clip) })),
      marks: marks.map(([a, b, c, d]) => [pt(a), pt(b), pt(c), pt(d)]),
    };
  });

  const sheetOf = new Map<number, number>();
  groups.forEach((g, s) => g.forEach((p) => sheetOf.set(p, s)));
  const outline = input.chapters
    .filter((c) => sheetOf.has(c.firstPage))
    .map((c) => ({ title: c.title, sheet: sheetOf.get(c.firstPage)! }));
  return { sheets, outline };
}
