/** Finding room for lettering inside a panel. */
import { inscribedRect } from '../geometry/vec';
import { shrinkPolygon } from '../layout';
import type { Point, Rect } from '../model';

export const PANEL_POSITIONS = [
  'auto',
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
] as const;
export type PanelPosition = (typeof PANEL_POSITIONS)[number];

/** Kept free between lettering and the panel's edge, mm. */
const MARGIN = 2.5;
/** Kept free between two pieces of lettering, mm. */
const GAP = 1.5;

/** The biggest upright rectangle in the panel with a margin to its edges. */
export function letteringArea(polygon: readonly Point[]): Rect {
  return inscribedRect(shrinkPolygon(polygon, MARGIN) ?? polygon);
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width + GAP &&
  b.x < a.x + a.width + GAP &&
  a.y < b.y + b.height + GAP &&
  b.y < a.y + a.height + GAP;

/**
 * Where a box of `size` goes in a panel (its top-left corner). "auto" takes
 * the first free spot that reads after everything in `taken`: down the panel,
 * and across it in the reading direction.
 */
export function placeInPanel(
  polygon: readonly Point[],
  size: { width: number; height: number },
  position: PanelPosition,
  direction: 'ltr' | 'rtl',
  taken: readonly Rect[] = [],
): Point {
  const area = letteringArea(polygon);
  const freeX = area.width - size.width;
  const freeY = area.height - size.height;
  // A box bigger than the area is centered over it.
  const at = (fx: number, fy: number): Point => ({
    x: area.x + (freeX > 0 ? freeX * fx : freeX / 2),
    y: area.y + (freeY > 0 ? freeY * fy : freeY / 2),
  });
  if (position !== 'auto') {
    const fx = position.endsWith('left') ? 0 : position.endsWith('right') ? 1 : 0.5;
    const fy = position.startsWith('top') ? 0 : position.startsWith('bottom') ? 1 : 0.5;
    return at(fx, fy);
  }
  const across = direction === 'rtl' ? [1, 0.5, 0] : [0, 0.5, 1];
  if (!taken.length) return at(across[0]!, 0);
  const last = taken.reduce((a, b) => (b.y > a.y ? b : a));
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    for (const fx of across) {
      const p = at(fx, i / steps);
      const box = { ...p, ...size };
      const after =
        p.y >= last.y + last.height / 2 ||
        (p.y >= last.y - GAP && (direction === 'rtl' ? p.x < last.x : p.x > last.x));
      if (after && !taken.some((t) => overlaps(box, t))) return p;
    }
  }
  return at(across[2]!, 1);
}
