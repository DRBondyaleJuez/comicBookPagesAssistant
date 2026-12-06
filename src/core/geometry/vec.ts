/**
 * Vector, segment and polygon utilities for the layout engine. Pure functions
 * over plain `{x, y}` points in page millimetres. Coordinates are y-down, so a
 * positive signed area means the polygon runs clockwise on screen.
 */
import type { Point, Rect } from '../model';

/** Distances below this (mm) count as zero. */
export const EPS = 1e-6;

export const vec = (x: number, y: number): Point => ({ x, y });
export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Point, s: number): Point => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
/** z-component of the 3D cross product; positive when b is clockwise from a on screen. */
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const length = (a: Point) => Math.hypot(a.x, a.y);
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
export const nearlyEqual = (a: number, b: number, eps = EPS) => Math.abs(a - b) <= eps;
export const samePoint = (a: Point, b: Point, eps = EPS) => distance(a, b) <= eps;

export function normalize(a: Point): Point {
  const l = length(a);
  return l > 0 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
}

/** The vector rotated 90° clockwise on screen. */
export const perp = (a: Point): Point => ({ x: -a.y, y: a.x });

/** Angle of a direction in radians, in (-π, π]. */
export const angleOf = (a: Point) => Math.atan2(a.y, a.x);

export interface Segment {
  a: Point;
  b: Point;
}

/** Parameter t of the projection of p onto the line through a→b (unclamped). */
export function projectT(p: Point, a: Point, b: Point): number {
  const d = sub(b, a);
  const l2 = dot(d, d);
  return l2 > 0 ? dot(sub(p, a), d) / l2 : 0;
}

/** Closest point on segment a→b to p, with its parameter t in [0, 1]. */
export function closestOnSegment(p: Point, a: Point, b: Point): { point: Point; t: number; dist: number } {
  const t = Math.min(1, Math.max(0, projectT(p, a, b)));
  const point = lerp(a, b, t);
  return { point, t, dist: distance(p, point) };
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  return closestOnSegment(p, a, b).dist;
}

/**
 * Parameter t of p along a→b if p lies on the segment (within eps), else null.
 */
export function pointOnSegmentT(p: Point, a: Point, b: Point, eps = EPS * 10): number | null {
  const { t, dist } = closestOnSegment(p, a, b);
  return dist <= eps ? t : null;
}

export interface SegmentHit {
  point: Point;
  /** Parameter along the first segment. */
  t: number;
  /** Parameter along the second segment. */
  u: number;
}

/**
 * Intersection of segments p1→p2 and q1→q2. Returns null for parallel or
 * collinear segments and when they do not meet. Endpoints count as touching.
 */
export function segmentIntersection(
  p1: Point,
  p2: Point,
  q1: Point,
  q2: Point,
  eps = EPS,
): SegmentHit | null {
  const r = sub(p2, p1);
  const s = sub(q2, q1);
  const denom = cross(r, s);
  const rl = length(r);
  const sl = length(s);
  if (rl === 0 || sl === 0 || Math.abs(denom) <= eps * rl * sl) return null;
  const qp = sub(q1, p1);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  const et = eps / rl;
  const eu = eps / sl;
  if (t < -et || t > 1 + et || u < -eu || u > 1 + eu) return null;
  return { point: lerp(p1, p2, t), t, u };
}

/** Intersection of the infinite lines through p1→p2 and q1→q2. */
export function lineIntersection(p1: Point, p2: Point, q1: Point, q2: Point): Point | null {
  const r = sub(p2, p1);
  const s = sub(q2, q1);
  const denom = cross(r, s);
  if (Math.abs(denom) <= 1e-12 * Math.max(1, length(r) * length(s))) return null;
  const t = cross(sub(q1, p1), s) / denom;
  return lerp(p1, p2, t);
}

/** True when the segments share a point other than a common endpoint, or overlap collinearly. */
export function segmentsCross(p1: Point, p2: Point, q1: Point, q2: Point, eps = EPS * 10): boolean {
  const shared = (x: Point) => samePoint(x, q1, eps) || samePoint(x, q2, eps);
  const r = sub(p2, p1);
  const s = sub(q2, q1);
  const rl = length(r);
  const sl = length(s);
  if (rl === 0 || sl === 0) return false;
  if (Math.abs(cross(r, s)) <= eps * rl * sl) {
    // Parallel: they only conflict when collinear and overlapping by more than a point.
    if (Math.abs(cross(sub(q1, p1), r)) / rl > eps) return false;
    const t0 = projectT(q1, p1, p2);
    const t1 = projectT(q2, p1, p2);
    const lo = Math.max(0, Math.min(t0, t1));
    const hi = Math.min(1, Math.max(t0, t1));
    return (hi - lo) * rl > eps;
  }
  const hit = segmentIntersection(p1, p2, q1, q2, eps);
  if (!hit) return false;
  return !(shared(hit.point) && (samePoint(hit.point, p1, eps) || samePoint(hit.point, p2, eps)));
}

// ─── Polygons ──────────────────────────────────────────────────────────────

/** Signed area (positive = clockwise on screen, since y points down). */
export function signedArea(poly: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export const polygonArea = (poly: readonly Point[]) => Math.abs(signedArea(poly));

export function centroid(poly: readonly Point[]): Point {
  const a = signedArea(poly);
  if (Math.abs(a) < EPS * EPS) {
    const n = poly.length || 1;
    return { x: poly.reduce((s, p) => s + p.x, 0) / n, y: poly.reduce((s, p) => s + p.y, 0) / n };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

/** Even-odd point-in-polygon test. Points on the boundary may go either way. */
export function polygonContains(poly: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from p to the polygon's outline. */
export function distanceToPolygon(poly: readonly Point[], p: Point): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    best = Math.min(best, distanceToSegment(p, poly[i]!, poly[(i + 1) % poly.length]!));
  }
  return best;
}

export function boundingBox(points: readonly Point[]): Rect {
  if (!points.length) return { x: 0, y: 0, width: 0, height: 0 };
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
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function rectPolygon(r: Rect): Point[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
}

/** Returns the polygon running clockwise on screen. */
export function clockwise(poly: Point[]): Point[] {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly;
}

/** Drops repeated and collinear vertices. */
export function simplifyPolygon(poly: readonly Point[], eps = EPS * 10): Point[] {
  let pts = poly.filter((p, i) => !samePoint(p, poly[(i + 1) % poly.length]!, eps));
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length]!;
      const next = pts[(i + 1) % pts.length]!;
      if (distanceToSegment(pts[i]!, prev, next) <= eps) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/**
 * Where a line through `p` with direction `dir` crosses the polygon's outline,
 * as parameters s along the line (point = p + dir·s), sorted.
 */
export function lineCrossings(poly: readonly Point[], p: Point, dir: Point): number[] {
  const out: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const s = sub(b, a);
    const denom = cross(dir, s);
    if (Math.abs(denom) < 1e-12) continue;
    const ap = sub(a, p);
    const u = cross(ap, dir) / denom;
    if (u < 0 || u >= 1) continue;
    out.push(cross(ap, s) / denom);
  }
  return out.sort((x, y) => x - y);
}

/**
 * A point well inside the polygon: the centroid when it is inside, otherwise
 * the middle of the widest horizontal span through the polygon.
 */
export function interiorPoint(poly: readonly Point[]): Point {
  const c = centroid(poly);
  if (polygonContains(poly, c) && distanceToPolygon(poly, c) > EPS * 100) return c;
  const box = boundingBox(poly);
  let best: { p: Point; w: number } | null = null;
  for (let k = 1; k < 16; k++) {
    const y = box.y + (box.height * k) / 16;
    const xs = lineCrossings(poly, { x: box.x - 1, y }, { x: 1, y: 0 }).map((s) => box.x - 1 + s);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const w = xs[i + 1]! - xs[i]!;
      if (!best || w > best.w) best = { p: { x: (xs[i]! + xs[i + 1]!) / 2, y }, w };
    }
  }
  return best?.p ?? c;
}
