import { computeLayout } from '@core/layout';
import { distanceToSegment, polygonContains } from '@core/geometry';
import type { EdgeId, LayoutGraph, PanelId, Point, Rect } from '@core/model';

/** The panel whose face (gutters included) contains a point. */
export function panelAt(layout: LayoutGraph, live: Rect, p: Point): PanelId | null {
  const shape = computeLayout(layout, live).panels.find((s) => polygonContains(s.face, p));
  return shape?.id ?? null;
}

/** Both ends of a divider, solved from constraints. */
export function dividerSegment(layout: LayoutGraph, live: Rect, edgeId: EdgeId): [Point, Point] | null {
  const edge = layout.edges.find((e) => e.id === edgeId);
  if (!edge) return null;
  const { positions } = computeLayout(layout, live);
  const a = positions.get(edge.a);
  const b = positions.get(edge.b);
  return a && b ? [a, b] : null;
}

/**
 * The divider under a point: within half its gutter, or `tolerance` mm for thin
 * gutters. The closest one wins.
 */
export function dividerAt(layout: LayoutGraph, live: Rect, p: Point, tolerance: number): EdgeId | null {
  const { positions } = computeLayout(layout, live);
  let best: EdgeId | null = null;
  let bestDist = Infinity;
  for (const e of layout.edges) {
    const a = positions.get(e.a);
    const b = positions.get(e.b);
    if (!a || !b) continue;
    const d = distanceToSegment(p, a, b);
    const reach = Math.max((e.gutter ?? layout.gutter) / 2, tolerance);
    if (d <= reach && d < bestDist) {
      best = e.id;
      bestDist = d;
    }
  }
  return best;
}

/** Resize cursor for a divider by its direction. */
export function dividerCursor(a: Point, b: Point): string {
  const angle = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 180) % 180;
  if (angle < 22.5 || angle >= 157.5) return 'ns-resize';
  if (angle < 67.5) return 'nesw-resize';
  if (angle < 112.5) return 'ew-resize';
  return 'nwse-resize';
}
