/** Points to mm. */
export const PT_TO_MM = 25.4 / 72;

/** The face a piece of text is set in; `size` is the font size in mm. */
export interface FontSpec {
  family: string;
  weight: number;
  italic: boolean;
  size: number;
}

/** Measures the advance width (mm) of a string set in a font. */
export type TextMeasurer = (text: string, font: FontSpec) => number;

/**
 * Rough advance widths (in em) for when no real font metrics are available,
 * such as in Node (CLI, MCP server, tests). Good enough to size boxes; the
 * browser installs a canvas-based measurer at start-up.
 */
function approxEm(ch: string): number {
  if (ch === ' ') return 0.28;
  if ("il.,:;!|'`".includes(ch)) return 0.28;
  if ('fjrt()[]{}'.includes(ch)) return 0.36;
  if ('mwMW@'.includes(ch)) return 0.86;
  if (/[A-Z0-9]/.test(ch)) return 0.64;
  if (ch.charCodeAt(0) > 0x2e80) return 1; // CJK and other wide scripts
  return 0.52;
}

export const approximateMeasurer: TextMeasurer = (text, font) => {
  let em = 0;
  for (const ch of text) em += approxEm(ch);
  return em * font.size * (font.weight >= 600 ? 1.06 : 1);
};

let current: TextMeasurer = approximateMeasurer;

/** Installs the measurer every text layout uses (the canvas installs a real one). */
export function setTextMeasurer(measurer: TextMeasurer): void {
  current = measurer;
}

export function getTextMeasurer(): TextMeasurer {
  return current;
}

/** The CSS/canvas font shorthand for a face, at `px` size. */
export function cssFont(font: Omit<FontSpec, 'size'>, px: number): string {
  return `${font.italic ? 'italic ' : ''}${font.weight} ${px}px ${fontStack(font.family)}`;
}

/** The family with a fallback, quoted for CSS. */
export function fontStack(family: string): string {
  return `"${family.replace(/"/g, '')}", "Comic Neue", sans-serif`;
}
