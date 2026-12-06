/**
 * Panel styling geometry: outer sides that extend to the trim or bleed,
 * rounded and inked (jittered) outlines, the inner line of a double border,
 * row/column gutter ratios and the numbers the inspector shows.
 */
import {
  bleedRect,
  liveArea,
  pageRect,
  type EdgeId,
  type LayoutGraph,
  type Panel,
  type PanelSideExtent,
  type Point,
  type ProjectSettings,
  type Rect,
} from '../model';
import { boundingBox, rectPolygon, signedArea } from '../geometry/vec';
import { computeLayout, overlapArea, shrinkPolygon, solveNodes, type PanelShape } from './graph';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

/** How close (mm) a point must be to a live-area side to count as on it. */
const ON = 1e-3;
/** Longest stretch when a slanted panel side is extended outwards, as a multiple of its length. */
const MAX_STRETCH = 50;

const isVertical = (side: Side) => side === 'top' || side === 'bottom';

/** The coordinate of a rectangle's side: y for top/bottom, x for left/right. */
export function sideLine(rect: Rect, side: Side): number {
  switch (side) {
    case 'top':
      return rect.y;
    case 'bottom':
      return rect.y + rect.height;
    case 'left':
      return rect.x;
    case 'right':
      return rect.x + rect.width;
  }
}

function onSide(p: Point, live: Rect, side: Side): boolean {
  const line = sideLine(live, side);
  return Math.abs((isVertical(side) ? p.y : p.x) - line) <= ON;
}

/** Live-area sides a panel outline runs along (touching at a single point does not count). */
export function panelBorderSides(polygon: readonly Point[], live: Rect): Side[] {
  const out = new Set<Side>();
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) <= ON) continue;
    for (const side of SIDES) if (onSide(a, live, side) && onSide(b, live, side)) out.add(side);
  }
  return SIDES.filter((s) => out.has(s));
}

export type SideTargets = Record<Side, number | null>;

/** Where each side of a panel should end: null to stay on the live area, else the trim or bleed line. */
export function extentTargets(settings: ProjectSettings, extent: Record<Side, PanelSideExtent>): SideTargets {
  const trim = pageRect(settings);
  const bleed = bleedRect(settings);
  const target = (side: Side) =>
    extent[side] === 'live' ? null : sideLine(extent[side] === 'trim' ? trim : bleed, side);
  return { top: target('top'), right: target('right'), bottom: target('bottom'), left: target('left') };
}

/**
 * Pushes the panel's sides that lie on the live-area border out to the target
 * lines. Corners where a gutter meets the border slide along the gutter, so
 * gutters (straight or slanted) carry on to the page edge.
 */
export function extendPolygon(polygon: readonly Point[], live: Rect, targets: SideTargets): Point[] {
  const sides = panelBorderSides(polygon, live).filter((s) => targets[s] !== null);
  if (!sides.length) return polygon.map((p) => ({ ...p }));
  const n = polygon.length;
  const marks: Set<Side>[] = polygon.map(() => new Set());
  for (let i = 0; i < n; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % n]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) <= ON) continue;
    for (const s of sides) {
      if (onSide(a, live, s) && onSide(b, live, s)) {
        marks[i]!.add(s);
        marks[(i + 1) % n]!.add(s);
      }
    }
  }
  const straight = (v: Point, list: Iterable<Side>) => {
    const out = { ...v };
    for (const s of list) {
      if (isVertical(s)) out.y = targets[s]!;
      else out.x = targets[s]!;
    }
    return out;
  };
  return polygon.map((v, i) => {
    const m = marks[i]!;
    if (!m.size) return { ...v };
    if (m.size > 1) return straight(v, m);
    const side = [...m][0]!;
    // A corner of the live area: the other side stays where it is.
    if (SIDES.some((s) => s !== side && onSide(v, live, s))) return straight(v, m);
    const prev = polygon[(i - 1 + n) % n]!;
    const next = polygon[(i + 1) % n]!;
    const u = onSide(prev, live, side) ? next : onSide(next, live, side) ? prev : null;
    if (!u) return straight(v, m);
    const target = targets[side]!;
    const dv = isVertical(side) ? v.y - u.y : v.x - u.x;
    if (Math.abs(dv) <= ON) return straight(v, m);
    const k = (target - (isVertical(side) ? u.y : u.x)) / dv;
    if (k < 1 || k > MAX_STRETCH) return straight(v, m);
    const p = { x: u.x + (v.x - u.x) * k, y: u.y + (v.y - u.y) * k };
    if (isVertical(side)) p.y = target;
    else p.x = target;
    return p;
  });
}

/** Panel outlines for a page as drawn: gutters applied and outer sides extended to trim or bleed. */
export function computePanels(layout: LayoutGraph, settings: ProjectSettings): PanelShape[] {
  const live = liveArea(settings);
  const panels = new Map(layout.panels.map((p) => [p.id, p]));
  return computeLayout(layout, live).panels.map((shape) => {
    const panel = panels.get(shape.id);
    if (!panel || SIDES.every((s) => panel.extent[s] === 'live')) return shape;
    return { ...shape, polygon: extendPolygon(shape.polygon, live, extentTargets(settings, panel.extent)) };
  });
}

/** Sampled outline with corners rounded to `radius` (clamped so neighbouring corners never overlap). */
export function roundedPolygon(points: readonly Point[], radius: number, segments = 6): Point[] {
  const n = points.length;
  if (radius <= 0 || n < 3) return points.map((p) => ({ ...p }));
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const a = points[(i - 1 + n) % n]!;
    const b = points[(i + 1) % n]!;
    const la = Math.hypot(a.x - p.x, a.y - p.y);
    const lb = Math.hypot(b.x - p.x, b.y - p.y);
    if (la <= ON || lb <= ON) {
      out.push({ ...p });
      continue;
    }
    const u1 = { x: (a.x - p.x) / la, y: (a.y - p.y) / la };
    const u2 = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb };
    const theta = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y)));
    if (theta < 1e-3 || theta > Math.PI - 1e-3) {
      out.push({ ...p });
      continue;
    }
    const tanHalf = Math.tan(theta / 2);
    let d = radius / tanHalf;
    const dMax = Math.min(la, lb) / 2;
    let r = radius;
    if (d > dMax) {
      d = dMax;
      r = d * tanHalf;
    }
    const bis = { x: u1.x + u2.x, y: u1.y + u2.y };
    const bl = Math.hypot(bis.x, bis.y);
    const cd = r / Math.sin(theta / 2);
    const c = { x: p.x + (bis.x / bl) * cd, y: p.y + (bis.y / bl) * cd };
    const t1 = { x: p.x + u1.x * d, y: p.y + u1.y * d };
    const t2 = { x: p.x + u2.x * d, y: p.y + u2.y * d };
    const a1 = Math.atan2(t1.y - c.y, t1.x - c.x);
    let sweep = Math.atan2(t2.y - c.y, t2.x - c.x) - a1;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    for (let k = 0; k <= segments; k++) {
      const ang = a1 + (sweep * k) / segments;
      out.push({ x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r });
    }
  }
  return out;
}

/** A small seeded random generator, so an inked border looks the same every time it is drawn. */
function random(seed: string) {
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

/** Largest sideways wobble (mm) of a fully rough border. */
export const ROUGH_AMPLITUDE = 0.6;

/**
 * An inked, hand-drawn version of an outline: each side is subdivided every
 * `step` mm and the new points wander sideways by up to `rough` × ROUGH_AMPLITUDE.
 * Corners stay put so neighbouring gutters stay even.
 */
export function roughPolygon(points: readonly Point[], rough: number, seed: string, step = 3): Point[] {
  if (rough <= 0 || points.length < 3) return points.map((p) => ({ ...p }));
  const next = random(seed);
  const amp = rough * ROUGH_AMPLITUDE;
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    out.push({ ...a });
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.floor(len / step);
    if (count < 2) continue;
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    let offset = 0;
    for (let k = 1; k < count; k++) {
      // A damped random walk: smooth wobble rather than zigzag noise; it eases back to 0 at the ends.
      offset = Math.max(-amp, Math.min(amp, offset * 0.6 + (next() * 2 - 1) * amp * 0.7));
      const ease = Math.min(1, k, count - k);
      const f = k / count;
      out.push({
        x: a.x + (b.x - a.x) * f + nx * offset * ease,
        y: a.y + (b.y - a.y) * f + ny * offset * ease,
      });
    }
  }
  return out;
}

/** Centre-to-centre gap between the two lines of a double border. */
export function doubleBorderGap(width: number): number {
  return Math.max(width * 2.5, 0.6);
}

export interface PanelOutlines {
  /** Fill and main stroke outline. */
  outer: Point[];
  /** Corner radius still to apply when tracing `outer` (0 when the points are already rounded). */
  radius: number;
  /** Inner line of a double border. */
  inner: Point[] | null;
  /** Corner radius still to apply when tracing `inner`. */
  innerRadius: number;
}

/** The outlines to draw for a panel, with its border effects applied. */
export function panelOutlines(panel: Panel, polygon: readonly Point[]): PanelOutlines {
  const { rough, double } = panel.borderEffect;
  const shape = (points: readonly Point[], radius: number) =>
    rough > 0 ? roughPolygon(roundedPolygon(points, radius), rough, panel.id) : points.map((p) => ({ ...p }));
  let inner: Point[] | null = null;
  let innerRadius = 0;
  if (double && panel.border.width > 0) {
    const gap = doubleBorderGap(panel.border.width);
    const shrunk = shrinkPolygon(polygon, gap);
    innerRadius = Math.max(0, panel.cornerRadius - gap);
    if (shrunk) inner = shape(shrunk, innerRadius);
  }
  return {
    outer: shape(polygon, panel.cornerRadius),
    radius: rough > 0 ? 0 : panel.cornerRadius,
    inner,
    innerRadius: rough > 0 ? 0 : innerRadius,
  };
}

/** Real size of a panel and how much of the trimmed page it covers. */
export function panelMetrics(polygon: readonly Point[], settings: ProjectSettings) {
  const box = boundingBox(polygon);
  const page = pageRect(settings);
  const visible = overlapArea(polygon, rectPolygon(page));
  return {
    width: box.width,
    height: box.height,
    area: Math.abs(signedArea(polygon)),
    /** Share of the page (0..1), counting only the part inside the trim. */
    pageShare: page.width * page.height > 0 ? visible / (page.width * page.height) : 0,
  };
}

/** Dividers running more across than down: the gutters between rows. */
export function horizontalEdges(layout: LayoutGraph, live: Rect): EdgeId[] {
  const pos = solveNodes(layout, live);
  return layout.edges
    .filter((e) => {
      const a = pos.get(e.a);
      const b = pos.get(e.b);
      return a && b && Math.abs(b.y - a.y) <= Math.abs(b.x - a.x);
    })
    .map((e) => e.id);
}

/**
 * The row-to-column gutter ratio a layout uses: the shared factor of every
 * horizontal divider's gutter over the page gutter (vertical ones having no
 * override), or null when dividers are set individually.
 */
export function rowGutterRatio(layout: LayoutGraph, live: Rect): number | null {
  if (layout.gutter <= 0) return null;
  const rows = new Set(horizontalEdges(layout, live));
  let ratio: number | null = null;
  for (const e of layout.edges) {
    const value = (e.gutter ?? layout.gutter) / layout.gutter;
    if (!rows.has(e.id)) {
      if (Math.abs(value - 1) > 1e-6) return null;
      continue;
    }
    if (ratio === null) ratio = value;
    else if (Math.abs(ratio - value) > 1e-6) return null;
  }
  return ratio ?? 1;
}
