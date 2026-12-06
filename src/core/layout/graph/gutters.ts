/**
 * Gutter insets. Every interior edge becomes a strip as wide as its gutter
 * (the layout gutter or the edge's own override); border sides get no strip.
 * A panel is its face minus the union of all strips, computed with Clipper2.
 * Butt-ended strips already give mitred corners wherever a face's angle is
 * 180° or less; at reflex corners a small kite fills in the mitre.
 */
import { Clipper, FillRule, type Path64, type Paths64 } from 'clipper2-js';
import type { EdgeId, LayoutGraph, Point } from '../../model';
import {
  EPS,
  add,
  distance,
  length,
  lineIntersection,
  normalize,
  perp,
  scale,
  signedArea,
  simplifyPolygon,
  sub,
} from '../../geometry/vec';
import type { Face, PlanarGraph } from './faces';

/** Clipper works in integers: 1 unit = 0.1 µm. */
const SCALE = 1e4;
/** Panels smaller than this (mm²) are dropped. */
export const MIN_PANEL_AREA = 0.25;
/** Longest mitre at a reflex corner, as a multiple of the gutter. */
const MITER_LIMIT = 4;

const toPath = (poly: readonly Point[]): Path64 =>
  poly.map((p) => ({ x: Math.round(p.x * SCALE), y: Math.round(p.y * SCALE) })) as Path64;
const fromPath = (path: Path64): Point[] => path.map((p) => ({ x: p.x / SCALE, y: p.y / SCALE }));
const paths = (list: readonly (readonly Point[])[]): Paths64 => list.map(toPath) as Paths64;

/** Same orientation for every clip polygon, so the non-zero union never cancels out. */
const cw = (poly: Point[]) => (signedArea(poly) < 0 ? poly.reverse() : poly);

export function edgeGutter(layout: LayoutGraph, edgeId: EdgeId): number {
  return layout.edges.find((e) => e.id === edgeId)?.gutter ?? layout.gutter;
}

/** The strip polygon around segment a→b, `width` wide, with flat ends. */
export function stripPolygon(a: Point, b: Point, width: number): Point[] {
  const n = scale(perp(normalize(sub(b, a))), width / 2);
  return cw([add(a, n), add(b, n), sub(b, n), sub(a, n)]);
}

/** Fills the mitre at reflex corners of a face where two interior sides meet. */
function reflexKites(face: Face, gutterOf: (id: EdgeId) => number): Point[][] {
  const out: Point[][] = [];
  const k = face.polygon.length;
  for (let i = 0; i < k; i++) {
    const inSide = face.sides[(i - 1 + k) % k];
    const outSide = face.sides[i];
    if (!inSide || !outSide) continue;
    const prev = face.polygon[(i - 1 + k) % k]!;
    const p = face.polygon[i]!;
    const next = face.polygon[(i + 1) % k]!;
    const d1 = normalize(sub(p, prev));
    const d2 = normalize(sub(next, p));
    // Clockwise face: a left turn (negative cross) is a reflex corner.
    if (d1.x * d2.y - d1.y * d2.x >= -1e-9) continue;
    const g1 = gutterOf(inSide) / 2;
    const g2 = gutterOf(outSide) / 2;
    if (g1 <= 0 && g2 <= 0) continue;
    const n1 = scale(perp(d1), g1);
    const n2 = scale(perp(d2), g2);
    const a1 = add(p, n1);
    const a2 = add(p, n2);
    const m = lineIntersection(add(prev, n1), a1, a2, add(next, n2));
    const limit = MITER_LIMIT * Math.max(g1, g2);
    const kite =
      m && distance(m, p) <= limit
        ? [p, a1, m, a2]
        : [p, a1, add(p, scale(normalize(add(n1, n2)), Math.max(g1, g2))), a2];
    if (Math.abs(signedArea(kite)) > EPS) out.push(cw(kite));
  }
  return out;
}

/** The union of all gutter strips, as Clipper paths. */
export function gutterRegion(layout: LayoutGraph, graph: PlanarGraph, faces: readonly Face[]): Paths64 {
  const gutterOf = (id: EdgeId) => edgeGutter(layout, id);
  const clips: Point[][] = [];
  for (const e of layout.edges) {
    const a = graph.positions.get(e.a);
    const b = graph.positions.get(e.b);
    const g = gutterOf(e.id);
    if (!a || !b || g <= 0 || length(sub(b, a)) <= EPS) continue;
    // Run strips past the live-area border so their ends never sit exactly on a
    // face's outline (Clipper would leave zero-width slivers there).
    const out = scale(normalize(sub(b, a)), g);
    const onBorder = (id: string) => layout.nodes.find((n) => n.id === id)?.constraint.type === 'border';
    clips.push(stripPolygon(onBorder(e.a) ? sub(a, out) : a, onBorder(e.b) ? add(b, out) : b, g));
  }
  for (const f of faces) clips.push(...reflexKites(f, gutterOf));
  return clips.length ? Clipper.Union(paths(clips), undefined, FillRule.NonZero) : ([] as unknown as Paths64);
}

/** The panel polygon left from a face once the gutters are cut away, or null if it collapses. */
export function insetFace(face: Face, gutters: Paths64): Point[] | null {
  const subject = paths([face.polygon]);
  const result = gutters.length ? Clipper.Difference(subject, gutters, FillRule.NonZero) : subject;
  let best: Point[] | null = null;
  let bestArea = 0;
  for (const path of result) {
    const poly = fromPath(path);
    const area = Math.abs(signedArea(poly));
    if (area > bestArea) {
      best = poly;
      bestArea = area;
    }
  }
  if (!best || bestArea < MIN_PANEL_AREA) return null;
  return cw(simplifyPolygon(best));
}

/**
 * A polygon shrunk by `inset` mm: whatever lies within `inset` of its outline
 * is cut away (mitred at convex corners, rounded at reflex ones). Returns the
 * largest piece left, or null if nothing is.
 */
export function shrinkPolygon(polygon: readonly Point[], inset: number): Point[] | null {
  const n = polygon.length;
  if (n < 3) return null;
  if (inset <= 0) return polygon.map((p) => ({ ...p }));
  const clips: Point[][] = [];
  for (let i = 0; i < n; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % n]!;
    if (length(sub(b, a)) > EPS) clips.push(stripPolygon(a, b, inset * 2));
    const disk: Point[] = [];
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      disk.push({ x: a.x + Math.cos(t) * inset, y: a.y + Math.sin(t) * inset });
    }
    clips.push(cw(disk));
  }
  const cut = Clipper.Union(paths(clips), undefined, FillRule.NonZero);
  const result = Clipper.Difference(paths([cw([...polygon])]), cut, FillRule.NonZero);
  let best: Point[] | null = null;
  let bestArea = 0;
  for (const path of result) {
    const poly = fromPath(path);
    const area = Math.abs(signedArea(poly));
    if (area > bestArea) {
      best = poly;
      bestArea = area;
    }
  }
  return best && bestArea > EPS ? cw(simplifyPolygon(best)) : null;
}

/** Area of the overlap of two polygons. */
export function overlapArea(a: readonly Point[], b: readonly Point[]): number {
  const result = Clipper.Intersect(paths([a]), paths([b]), FillRule.NonZero);
  return result.reduce((s, p) => s + Math.abs(signedArea(fromPath(p))), 0);
}

/** Area of the union of polygons. */
export function unionArea(polys: readonly (readonly Point[])[]): number {
  if (!polys.length) return 0;
  const result = Clipper.Union(paths(polys.map((p) => cw([...p]))), undefined, FillRule.NonZero);
  // Holes come back with the opposite orientation, so the signed sum is the net area.
  return Math.abs(result.reduce((s, p) => s + signedArea(fromPath(p)), 0));
}

/** Area of the gutter region inside a polygon (usually the live area). */
export function regionAreaWithin(region: Paths64, within: readonly Point[]): number {
  if (!region.length) return 0;
  const result = Clipper.Intersect(region, paths([within]), FillRule.NonZero);
  return Math.abs(result.reduce((s, p) => s + signedArea(fromPath(p)), 0));
}
