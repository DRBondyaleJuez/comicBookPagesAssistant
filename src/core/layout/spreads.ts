import type { ReadingDirection } from '../model';

/**
 * Facing pages. Pages are paired in reading order; with `firstPageAlone` the
 * first page sits on its own (a cover or a right-hand first page), then pages
 * pair up 2–3, 4–5… The last page may be alone.
 */
export function spreadGroups(count: number, firstPageAlone = true): number[][] {
  const groups: number[][] = [];
  let i = 0;
  if (firstPageAlone && count > 0) {
    groups.push([0]);
    i = 1;
  }
  for (; i < count; i += 2) groups.push(i + 1 < count ? [i, i + 1] : [i]);
  return groups;
}

/** One spread as it appears on screen: the page on the left and the page on the right. */
export interface Spread<T> {
  left: T | null;
  right: T | null;
}

/**
 * Spreads with sides. Left-to-right books put the earlier page of a pair on
 * the left and a lone first page on the right; right-to-left books mirror both.
 * A lone last page goes on the side the next page would start.
 */
export function spreadsOf<T>(
  items: readonly T[],
  direction: ReadingDirection,
  firstPageAlone = true,
): Spread<T>[] {
  const rtl = direction === 'rtl';
  return spreadGroups(items.length, firstPageAlone).map((group) => {
    const [a, b] = group.map((i) => items[i]!);
    if (b !== undefined) return rtl ? { left: b, right: a! } : { left: a!, right: b };
    // A lone page: the first one sits on the recto (right in LTR), a last one on the verso.
    const first = group[0] === 0 && firstPageAlone;
    const onRight = first !== rtl;
    return onRight ? { left: null, right: a! } : { left: a!, right: null };
  });
}

/** The page facing `item` in its spread, and the side it is on; null when it is alone. */
export function facingPage<T>(
  items: readonly T[],
  item: T,
  direction: ReadingDirection,
  firstPageAlone = true,
): { page: T; side: 'left' | 'right' } | null {
  for (const s of spreadsOf(items, direction, firstPageAlone)) {
    if (s.left === item && s.right !== null) return { page: s.right, side: 'right' };
    if (s.right === item && s.left !== null) return { page: s.left, side: 'left' };
  }
  return null;
}

/** Which side `item` is on in its spread. */
export function sideOf<T>(
  items: readonly T[],
  item: T,
  direction: ReadingDirection,
  firstPageAlone = true,
): 'left' | 'right' | null {
  for (const s of spreadsOf(items, direction, firstPageAlone)) {
    if (s.left === item) return 'left';
    if (s.right === item) return 'right';
  }
  return null;
}
