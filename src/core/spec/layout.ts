/** Turns the layout part of a page spec into dividers, and a page's dividers back into a spec. */
import { CommandError } from '../commands/types';
import { polygonArea, boundingBox } from '../geometry/vec';
import {
  UNIT_RECT,
  attachmentAt,
  computeLayout,
  drawLayout,
  normalizeLayout,
  type DrawnLine,
} from '../layout';
import type { EdgeId, LayoutEdge, LayoutGraph, NodeId, Point, Rect } from '../model';
import type { PageSpec, ParsedPageSpec, SpecDivider } from './schema';

type Direction = 'ltr' | 'rtl';
type Pt = [number, number];

/**
 * How close a divider's end must be to what it meets, as shares of the live
 * area: first as exact as four decimals are, then (for ends that rest on
 * nothing that way) as rough as somebody may write them by eye.
 */
const REACHES = [0.0003, 0.004, 0.02] as const;
const PLACES = 1e4;
const tidy = (v: number) => Math.min(1, Math.max(0, Math.round(v * PLACES) / PLACES)) + 0;

// ---------- spec → layout ----------

/** Running shares of a list of ratios: [1, 1, 2] → [0.25, 0.5]. */
function cuts(ratios: readonly number[]): number[] {
  const total = ratios.reduce((a, b) => a + b, 0);
  let at = 0;
  return ratios.slice(0, -1).map((r) => (at += r) / total);
}

/** The layout of rows of panels, in template space (the live area is the unit square). */
export function rowsLayout(rows: NonNullable<ParsedPageSpec['rows']>, direction: Direction): LayoutGraph {
  const ys = cuts(rows.map((r) => r.height));
  const lines: DrawnLine[] = ys.map((y) => ({
    points: [
      [0, y],
      [1, y],
    ],
  }));
  rows.forEach((row, i) => {
    const widths = row.panels.map((p) => p.width);
    if (direction === 'rtl') widths.reverse();
    for (const x of cuts(widths)) {
      lines.push({
        points: [
          [x, ys[i - 1] ?? 0],
          [x, ys[i] ?? 1],
        ],
      });
    }
  });
  return drawLayout(lines, 0.00001);
}

/**
 * The layout of free dividers, in template space. They can come in any order:
 * a divider is drawn once what its ends rest on is there.
 */
export function dividersLayout(dividers: readonly SpecDivider[], gutter: number): LayoutGraph {
  let waiting = dividers.map((d, i) => ({ ...d, number: i + 1 }));
  const lines: DrawnLine[] = [];
  let layout = drawLayout([], REACHES[0], gutter);
  while (waiting.length) {
    const readyAt = (reach: number) => {
      const rests = ([x, y]: Pt) => attachmentAt(layout, UNIT_RECT, { x, y }, reach).kind !== 'free';
      return waiting
        .filter((d) => rests(d.points[0] as Pt) && rests(d.points.at(-1) as Pt))
        .map((d) => ({ ...d, snap: reach }));
    };
    let ready: ReturnType<typeof readyAt> = [];
    for (const reach of REACHES) if (!ready.length) ready = readyAt(reach);
    if (!ready.length) {
      const numbers = waiting.map((d) => d.number).join(', ');
      throw new CommandError(
        'loose-divider',
        waiting.length > 1
          ? `Dividers ${numbers} do not reach the border or another divider`
          : `Divider ${numbers} does not reach the border or another divider`,
        'Both ends must have x or y at 0 or 1, or lie on another divider.',
      );
    }
    lines.push(...ready.map(({ points, gutter, snap }) => ({ points: points as Pt[], gutter, snap })));
    layout = drawLayout(lines, REACHES[0], gutter);
    waiting = waiting.filter((d) => !ready.some((r) => r.number === d.number));
  }
  return layout;
}

// ---------- layout → spec ----------

/** Ratios as small whole numbers when they are (1, 2, 1), or else as shares of the whole. */
export function ratiosOf(sizes: readonly number[]): number[] {
  const total = sizes.reduce((a, b) => a + b, 0);
  for (let parts = sizes.length; parts <= 24; parts++) {
    const n = sizes.map((s) => (s / total) * parts);
    if (n.every((v) => v > 0.5 && Math.abs(v - Math.round(v)) < 1e-3)) return n.map(Math.round);
  }
  return sizes.map((s) => Math.round((s / total) * PLACES) / PLACES);
}

type Rows = { height: number; widths: number[] }[];

/** The layout as rows across the whole page, or null when it is something else. Widths in reading order. */
export function layoutRows(layout: LayoutGraph, live: Rect, direction: Direction): Rows | null {
  if (layout.edges.some((e) => e.gutter !== undefined)) return null;
  const tolerance = 0.02;
  const near = (a: number, b: number) => Math.abs(a - b) <= tolerance;
  const faces = computeLayout(layout, live).faces.map((f) => ({
    ...boundingBox(f.polygon),
    area: polygonArea(f.polygon),
  }));
  if (!faces.every((f) => Math.abs(f.width * f.height - f.area) <= tolerance * (f.width + f.height)))
    return null;
  faces.sort((a, b) => (near(a.y, b.y) ? a.x - b.x : a.y - b.y));
  const rows: (typeof faces)[] = [];
  for (const f of faces) {
    const row = rows.at(-1);
    if (row && near(row[0]!.y, f.y)) {
      if (!near(row[0]!.height, f.height)) return null;
      row.push(f);
    } else rows.push([f]);
  }
  for (const row of rows) {
    const width = row.reduce((sum, f) => sum + f.width, 0);
    if (!near(row[0]!.x, live.x) || Math.abs(width - live.width) > tolerance * row.length) return null;
  }
  const heights = ratiosOf(rows.map((r) => r[0]!.height));
  return rows.map((row, i) => {
    const widths = ratiosOf(row.map((f) => f.width));
    return { height: heights[i]!, widths: direction === 'rtl' ? widths.reverse() : widths };
  });
}

/** The layout's dividers as lines that run as far as they go straight, in shares of the live area. */
export function layoutDividers(source: LayoutGraph, live: Rect): NonNullable<PageSpec['dividers']> {
  const layout = normalizeLayout(source, live);
  const nodes = new Map(layout.nodes.map((n) => [n.id, n]));
  const left = new Map<EdgeId, LayoutEdge>(layout.edges.map((e) => [e.id, e]));
  // Angles are judged in mm: the unit square stretches them.
  const direction = (a: NodeId, b: NodeId): Point => {
    const [p, q] = [nodes.get(a)!, nodes.get(b)!];
    const d = { x: (q.x - p.x) * live.width, y: (q.y - p.y) * live.height };
    const n = Math.hypot(d.x, d.y) || 1;
    return { x: d.x / n, y: d.y / n };
  };
  const other = (e: LayoutEdge, n: NodeId) => (e.a === n ? e.b : e.a);
  const drawn = new Set<NodeId>();
  const rests = (n: NodeId) => nodes.get(n)!.constraint.type !== 'free' || drawn.has(n);
  const edgesAt = (n: NodeId) => [...left.values()].filter((e) => e.a === n || e.b === n);

  const out: NonNullable<PageSpec['dividers']> = [];
  while (left.size) {
    const starts = layout.nodes.filter((n) => edgesAt(n.id).length > 0);
    const start =
      starts.find((n) => n.constraint.type === 'border') ?? starts.find((n) => rests(n.id)) ?? starts[0]!;
    let edge: LayoutEdge | undefined = edgesAt(start.id)[0]!;
    const { gutter } = edge;
    const path: NodeId[] = [start.id];
    while (edge) {
      const from = path.at(-1)!;
      const to = other(edge, from);
      left.delete(edge.id);
      const heading = direction(from, to);
      const closed = path.includes(to);
      path.push(to);
      if (closed) break;
      const next = edgesAt(to)
        .filter((e) => e.gutter === gutter)
        .map((e) => {
          const d = direction(to, other(e, to));
          return { e, straight: d.x * heading.x + d.y * heading.y };
        })
        .sort((a, b) => b.straight - a.straight)[0];
      // A line that has something to rest on only goes on if it goes straight on.
      edge = next && (next.straight > 0.99999 || !rests(to)) ? next.e : undefined;
    }
    path.forEach((n) => drawn.add(n));
    const bends = path.filter((n, i) => {
      if (i === 0 || i === path.length - 1) return true;
      const [a, b] = [direction(path[i - 1]!, n), direction(n, path[i + 1]!)];
      return a.x * b.x + a.y * b.y <= 0.99999;
    });
    out.push({
      points: bends.map((n): Pt => [tidy(nodes.get(n)!.x), tidy(nodes.get(n)!.y)]),
      ...(gutter !== undefined ? { gutter: Math.round(gutter * 100) / 100 } : {}),
    });
  }
  // The order doesn't matter when they are drawn again, so list them from the top down.
  return out.sort(({ points: [p] }, { points: [q] }) => p![1] - q![1] || p![0] - q![0]);
}
