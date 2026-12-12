/**
 * Geometry for free shapes. Shape points are stored normalized to the
 * element's box (0..1); the box may be rotated about its center.
 */
import type { BezierHandles, Burst, Point, Rect } from '../model';

export interface PathNode {
  p: Point;
  /** Incoming handle, or null for a sharp corner. */
  in: Point | null;
  /** Outgoing handle, or null. */
  out: Point | null;
}

/** A box with its rotation (degrees, clockwise, about its center). */
export type RotatedBox = Rect & { rotation: number };

/** Smallest box side (mm) a drawn shape gets, so flat lines stay selectable. */
export const MIN_SHAPE_SIZE = 1;

/** A repeatable pseudo-random sequence in [0, 1) for a seed string. */
export function seededRandom(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The outline of a star or burst, normalized to its box. Jitter varies each
 * spike's length and angle, seeded so a shape always looks the same.
 */
export function burstPoints(burst: Burst, seed: string): Point[] {
  const next = seededRandom(seed);
  const n = burst.points;
  const step = Math.PI / n;
  const out: Point[] = [];
  for (let i = 0; i < n * 2; i++) {
    const outer = i % 2 === 0;
    const wobble = burst.jitter * (next() * 2 - 1);
    const r = outer ? 0.5 * (1 - burst.jitter * 0.45 * next()) : 0.5 * burst.innerRadius * (1 + wobble * 0.3);
    const angle = -Math.PI / 2 + i * step + (outer ? wobble * step * 0.45 : 0);
    out.push({ x: 0.5 + Math.cos(angle) * Math.min(0.5, r), y: 0.5 + Math.sin(angle) * Math.min(0.5, r) });
  }
  return out;
}

/** A regular polygon with `sides` corners, pointing up, normalized to its box. */
export function regularPolygon(sides: number): Point[] {
  return Array.from({ length: sides }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    return { x: 0.5 + Math.cos(a) / 2, y: 0.5 + Math.sin(a) / 2 };
  });
}

function bounds(points: readonly Point[]): Rect {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const p of points) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  // Keep a minimum size, centered on the points.
  const w = Math.max(MIN_SHAPE_SIZE, x2 - x1);
  const h = Math.max(MIN_SHAPE_SIZE, y2 - y1);
  return { x: (x1 + x2) / 2 - w / 2, y: (y1 + y2) / 2 - h / 2, width: w, height: h };
}

const normalize = (p: Point, box: Rect): Point => ({
  x: (p.x - box.x) / box.width,
  y: (p.y - box.y) / box.height,
});
const denormalize = (p: Point, box: Rect): Point => ({
  x: box.x + p.x * box.width,
  y: box.y + p.y * box.height,
});

export interface FittedShape {
  box: Rect;
  points: Point[];
  curves: BezierHandles[];
}

/** Box and normalized points for a path drawn in page mm (the handles are inside the box too). */
export function fitPath(nodes: readonly PathNode[]): FittedShape {
  const all = nodes.flatMap((n) => [n.p, ...(n.in ? [n.in] : []), ...(n.out ? [n.out] : [])]);
  const box = bounds(all);
  return {
    box,
    points: nodes.map((n) => normalize(n.p, box)),
    curves: nodes.some((n) => n.in || n.out)
      ? nodes.map((n) => ({
          in: n.in ? normalize(n.in, box) : null,
          out: n.out ? normalize(n.out, box) : null,
        }))
      : [],
  };
}

/** Box and normalized points for a polygon drawn in page mm. */
export function fitPoints(points: readonly Point[]): FittedShape {
  return fitPath(points.map((p) => ({ p, in: null, out: null })));
}

function rotate(p: Point, about: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const dx = p.x - about.x;
  const dy = p.y - about.y;
  return { x: about.x + dx * cos - dy * sin, y: about.y + dx * sin + dy * cos };
}

const center = (b: Rect): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** A normalized shape point on the page (rotation applied). */
export function shapePointToPage(e: RotatedBox, q: Point): Point {
  return rotate(denormalize(q, e), center(e), e.rotation);
}

/** A page point in the shape's own unrotated frame (page mm). */
export function pageToShapeFrame(e: RotatedBox, p: Point): Point {
  return rotate(p, center(e), -e.rotation);
}

/** The path nodes of a shape in its unrotated frame (page mm). */
export function shapeNodes(
  e: RotatedBox & { points: readonly Point[]; curves: readonly BezierHandles[] },
): PathNode[] {
  return e.points.map((q, i) => {
    const c = e.curves[i];
    return {
      p: denormalize(q, e),
      in: c?.in ? denormalize(c.in, e) : null,
      out: c?.out ? denormalize(c.out, e) : null,
    };
  });
}

/**
 * New box and normalized points after editing a shape's nodes (given in its
 * unrotated frame), keeping every node where it is on the page even though
 * the box, and so the rotation center, changes.
 */
export function reframeShape(e: RotatedBox, nodes: readonly PathNode[]): Rect & Omit<FittedShape, 'box'> {
  const fitted = fitPath(nodes);
  const local = center(fitted.box);
  const world = rotate(local, center(e), e.rotation);
  return {
    x: world.x - fitted.box.width / 2,
    y: world.y - fitted.box.height / 2,
    width: fitted.box.width,
    height: fitted.box.height,
    points: fitted.points,
    curves: fitted.curves,
  };
}
