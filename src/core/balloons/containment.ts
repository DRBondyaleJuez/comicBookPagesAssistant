/**
 * Keeping balloons and text inside panels. Panels can be any simple polygon
 * (non-convex ones included), so the moves are found exactly with a
 * Minkowski sum instead of edge-by-edge pushing.
 */
import { Clipper, FillRule, type Path64, type Paths64 } from 'clipper2-js';
import type { BalloonElement, Containment, Point, Rect, TextElement } from '../model';
import { closestOnSegment, interiorPoint, polygonContains, signedArea } from '../geometry/vec';
import { shapePointToPage } from '../geometry/shapes';
import { balloonOutline } from './geometry';

/** Space kept between a contained balloon and its panel's edge, mm. */
export const CONTAIN_MARGIN = 1.5;

/** Elements that can float above panels or sit inside one. */
export type Containable = BalloonElement | TextElement;

export function isContainable(e: { type: string }): e is Containable {
  return e.type === 'balloon' || e.type === 'text';
}

/** Clipper works in integers: 1 unit = 0.1 µm. */
const SCALE = 1e4;
const toPath = (poly: readonly Point[]): Path64 =>
  poly.map((p) => ({ x: Math.round(p.x * SCALE), y: Math.round(p.y * SCALE) })) as Path64;
const fromPath = (path: Path64): Point[] => path.map((p) => ({ x: p.x / SCALE, y: p.y / SCALE }));

/**
 * The smallest move that puts `shape` entirely inside `container`, or null
 * if it does not fit anywhere. Both are polygons in page mm.
 */
export function containMove(shape: readonly Point[], container: readonly Point[]): Point | null {
  if (shape.length < 3 || container.length < 3) return null;
  const s0 = shape[0]!;
  // Where s0 may go: inside the container, but not where the shape would
  // cross its outline (the outline swept by the shape, seen from s0).
  const pattern = toPath(shape.map((p) => ({ x: s0.x - p.x, y: s0.y - p.y })));
  const outline = toPath(container);
  const swept = Clipper.MinkowskiSum(pattern, outline, true);
  const pieces = Clipper.Difference([outline] as Paths64, swept, FillRule.NonZero)
    .map(fromPath)
    // The swept band runs along the whole outline, so no piece has holes.
    .filter((piece) => Math.abs(signedArea(piece)) > 1e-6);
  let best: { point: Point; dist: number } | null = null;
  for (const piece of pieces) {
    // A piece is either all good or all bad: bad when the shape would swallow the container.
    const at = interiorPoint(piece);
    const moved = shape.map((p) => ({ x: p.x + at.x - s0.x, y: p.y + at.y - s0.y }));
    if (polygonContains(moved, container[0]!)) continue;
    if (polygonContains(piece, s0)) return { x: 0, y: 0 };
    for (let i = 0; i < piece.length; i++) {
      const hit = closestOnSegment(s0, piece[i]!, piece[(i + 1) % piece.length]!);
      if (!best || hit.dist < best.dist) best = { point: hit.point, dist: hit.dist };
    }
  }
  return best ? { x: best.point.x - s0.x, y: best.point.y - s0.y } : null;
}

/**
 * Like containMove, shrinking the shape about `center` first if it is too
 * big: the largest scale (≤ 1) at which it fits, and the move after scaling.
 */
export function containFit(
  shape: readonly Point[],
  container: readonly Point[],
  center: Point,
): { scale: number; move: Point } | null {
  const move = containMove(shape, container);
  if (move) return { scale: 1, move };
  const scaled = (k: number) =>
    shape.map((p) => ({ x: center.x + (p.x - center.x) * k, y: center.y + (p.y - center.y) * k }));
  let lo = 0;
  let hi = 1;
  let found: { scale: number; move: Point } | null = null;
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2;
    const m = containMove(scaled(mid), container);
    if (m) {
      lo = mid;
      found = { scale: mid, move: m };
    } else hi = mid;
  }
  return found && found.scale > 0.05 ? found : null;
}

/** The outline that must stay inside: a balloon's body (not its tails) or a text's box, on the page. */
export function containOutline(e: Containable): Point[] {
  if (e.type === 'balloon') return balloonOutline(e);
  const corners = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  return corners.map((q) => shapePointToPage(e, q));
}

/** The default placement of new balloons of a kind (and of text, as 'text'). */
export function builtInContainment(kind: BalloonElement['kind'] | 'text'): Containment {
  return kind === 'caption' || kind === 'narration' ? 'contain' : 'float';
}

/** The bounding box's center of a rect. */
export function rectCenter(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}
