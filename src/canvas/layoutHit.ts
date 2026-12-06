import { computeLayout } from '@core/layout';
import { distanceToSegment, polygonContains } from '@core/geometry';
import type { EdgeId, LayoutGraph, NodeId, PanelId, Point, Rect } from '@core/model';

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

/** The closest of the given nodes within `tolerance` mm of a point. */
export function nodeAt(
  layout: LayoutGraph,
  live: Rect,
  p: Point,
  tolerance: number,
  ids: 'all' | readonly NodeId[],
): NodeId | null {
  const { positions } = computeLayout(layout, live);
  let best: NodeId | null = null;
  let bestDist = tolerance;
  for (const n of layout.nodes) {
    if (ids !== 'all' && !ids.includes(n.id)) continue;
    const q = positions.get(n.id);
    if (!q) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bestDist) {
      best = n.id;
      bestDist = d;
    }
  }
  return best;
}

/** Nodes of the given dividers: their ends and the T-junctions sitting on them. */
export function nodesOfEdges(layout: LayoutGraph, edgeIds: readonly EdgeId[]): NodeId[] {
  const out = new Set<NodeId>();
  for (const e of layout.edges) {
    if (!edgeIds.includes(e.id)) continue;
    out.add(e.a).add(e.b);
  }
  for (const n of layout.nodes) {
    if (n.constraint.type === 'edge' && edgeIds.includes(n.constraint.edgeId)) out.add(n.id);
  }
  return [...out];
}
