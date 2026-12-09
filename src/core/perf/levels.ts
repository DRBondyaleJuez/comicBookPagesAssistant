/**
 * Image detail levels for the screen, like mipmaps: each level halves the
 * longest side, from the screen maximum down to a small floor. The canvas
 * decodes the smallest level that still covers what is shown, so a page of
 * small panels does not hold full-size images in memory.
 */

/** Longest side of the largest level (px). */
export const LEVEL_MAX = 2560;
/** Longest side of the smallest level (px). */
export const LEVEL_MIN = 256;

/** The levels for an image whose longest side is `longSide` px, largest first. */
export function imageLevels(longSide: number, max = LEVEL_MAX, min = LEVEL_MIN): number[] {
  const top = Math.max(1, Math.min(Math.round(longSide), max));
  const levels = [top];
  for (let s = top / 2; s >= min; s /= 2) levels.push(Math.round(s));
  return levels;
}

/**
 * The level to decode for an image drawn `shownPx` device pixels long:
 * the smallest that is at least that big (or the largest level).
 */
export function pickLevel(longSide: number, shownPx: number, max = LEVEL_MAX, min = LEVEL_MIN): number {
  const levels = imageLevels(longSide, max, min);
  let pick = levels[0]!;
  for (const level of levels) if (level >= shownPx) pick = level;
  return pick;
}

/** Memory an RGBA bitmap uses. */
export const bitmapBytes = (width: number, height: number) => width * height * 4;
