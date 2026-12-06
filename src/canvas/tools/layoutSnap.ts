import type { SnapGuide } from '@core/geometry';
import type { LayoutGraph, NodeId, Point, Rect } from '@core/model';
import { SNAP_PX } from './snapping';
import type { ToolContext } from './types';

export type Axis = 'x' | 'y';

const FRACTIONS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];

/**
 * Positions a divider snaps to along one axis: halves, thirds and quarters of
 * the live area (and of `region`, the panel being cut), guides, and the nodes
 * of other dividers.
 */
export function layoutSnapValues(
  ctx: ToolContext,
  layout: LayoutGraph,
  axis: Axis,
  region?: Rect,
  exclude: readonly NodeId[] = [],
): number[] {
  if (!ctx.snap.enabled) return [];
  const out: number[] = [];
  const along = (r: Rect) => (axis === 'x' ? [r.x, r.width] : [r.y, r.height]) as [number, number];
  if (ctx.snap.page) {
    for (const r of region ? [ctx.live, region] : [ctx.live]) {
      const [start, size] = along(r);
      for (const f of FRACTIONS) out.push(start + size * f);
    }
  }
  const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
  if (ctx.snap.guides && ctx.guidesVisible && page) {
    const key = axis === 'x' ? 'vertical' : 'horizontal';
    out.push(...page.guides[key], ...ctx.project.guides[key]);
  }
  if (ctx.snap.elements) {
    for (const n of layout.nodes) if (!exclude.includes(n.id)) out.push(n[axis]);
  }
  return out;
}

/** Snaps a value to the nearest candidate within the snap distance. */
export function snapValue(value: number, candidates: readonly number[], zoom: number): number | null {
  const tolerance = SNAP_PX / zoom;
  let best: number | null = null;
  for (const c of candidates) {
    if (Math.abs(c - value) <= tolerance && (best === null || Math.abs(c - value) < Math.abs(best - value)))
      best = c;
  }
  return best;
}

/** A smart guide across the live area at a snapped position. */
export function layoutGuide(live: Rect, axis: Axis, value: number): SnapGuide {
  return axis === 'x'
    ? { axis, value, start: live.y, end: live.y + live.height, source: 'guide' }
    : { axis, value, start: live.x, end: live.x + live.width, source: 'guide' };
}

/** Whether a direction is closer to vertical than horizontal. */
export const mostlyVertical = (d: Point) => Math.abs(d.y) > Math.abs(d.x);
