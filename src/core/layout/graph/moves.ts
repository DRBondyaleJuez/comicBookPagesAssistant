/**
 * Moving nodes and dividers, removing dividers and grid splits. Like the other
 * graph edits these work in place, so they run on Immer drafts too.
 */
import type { EdgeId, LayoutGraph, NodeId, PanelId, Point, Rect } from '../../model';
import { add, boundingBox, lineCrossings, lineIntersection, projectT } from '../../geometry/vec';
import { extractFaces, type Face } from './faces';
import { assignFaces } from './compute';
import { borderPoint, borderT, solveNodes } from './solve';
import { splitFace } from './edit';

export interface NodeMove {
  nodeId: NodeId;
  /** Where the node should go; constrained nodes take the closest point they can reach. */
  x: number;
  y: number;
}

/** Keeps T-junctions off their host edge's ends. */
const T_MARGIN = 0.001;

/**
 * Moves nodes (in place). Free nodes go where they are told; border nodes slide
 * along their side and T-junctions along their host edge. Locked nodes stay.
 */
export function moveNodes(layout: LayoutGraph, live: Rect, moves: readonly NodeMove[]): void {
  const positions = solveNodes(layout, live);
  const edges = new Map(layout.edges.map((e) => [e.id, e]));
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  for (const m of moves) {
    const n = byId.get(m.nodeId);
    if (!n || n.locked) continue;
    const p = { x: m.x, y: m.y };
    const c = n.constraint;
    if (c.type === 'free') {
      n.x = p.x;
      n.y = p.y;
    } else if (c.type === 'border') {
      c.t = borderT(live, c.side, p);
    } else {
      const host = edges.get(c.edgeId);
      const a = host && positions.get(host.a);
      const b = host && positions.get(host.b);
      if (a && b) c.t = Math.min(1 - T_MARGIN, Math.max(T_MARGIN, projectT(p, a, b)));
    }
  }
}

/** The line a node slides along: its border side or host edge, or null for free nodes. */
function hostLine(
  layout: LayoutGraph,
  live: Rect,
  positions: Map<NodeId, Point>,
  nodeId: NodeId,
): [Point, Point] | null {
  const n = layout.nodes.find((x) => x.id === nodeId);
  if (!n) return null;
  const c = n.constraint;
  if (c.type === 'border') return [borderPoint(live, c.side, 0), borderPoint(live, c.side, 1)];
  if (c.type === 'edge') {
    const host = layout.edges.find((e) => e.id === c.edgeId);
    const a = host && positions.get(host.a);
    const b = host && positions.get(host.b);
    return a && b ? [a, b] : null;
  }
  return null;
}

/**
 * Node moves that drag a divider by `delta`. With `keepAngle` the divider moves
 * parallel to itself, so its constrained ends slide to where the shifted line
 * meets their border or host edge; otherwise each end follows the pointer as
 * closely as its constraint allows.
 */
export function dividerMoves(
  layout: LayoutGraph,
  live: Rect,
  edgeId: EdgeId,
  delta: Point,
  keepAngle: boolean,
): NodeMove[] {
  const edge = layout.edges.find((e) => e.id === edgeId);
  if (!edge) return [];
  const positions = solveNodes(layout, live);
  const a = positions.get(edge.a)!;
  const b = positions.get(edge.b)!;
  const a2 = add(a, delta);
  const b2 = add(b, delta);
  return [edge.a, edge.b].map((nodeId, i) => {
    const moved = i === 0 ? a2 : b2;
    if (keepAngle) {
      const line = hostLine(layout, live, positions, nodeId);
      const hit = line && lineIntersection(a2, b2, line[0], line[1]);
      if (hit) return { nodeId, x: hit.x, y: hit.y };
    }
    return { nodeId, x: moved.x, y: moved.y };
  });
}

/**
 * Removes dividers (in place). T-junctions on removed dividers become free
 * nodes, dividers left hanging are removed too, and unused nodes go away.
 * Returns every edge that was removed.
 */
export function removeEdges(layout: LayoutGraph, live: Rect, ids: readonly EdgeId[]): EdgeId[] {
  const positions = solveNodes(layout, live);
  const removed = new Set(ids);
  const freeOrphans = () => {
    for (const n of layout.nodes) {
      if (n.constraint.type === 'edge' && removed.has(n.constraint.edgeId)) {
        const p = positions.get(n.id)!;
        n.x = p.x;
        n.y = p.y;
        n.constraint = { type: 'free' };
      }
    }
  };
  for (;;) {
    freeOrphans();
    const kept = layout.edges.filter((e) => !removed.has(e.id));
    const degree = new Map<NodeId, number>();
    for (const e of kept) {
      degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
      degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
    }
    const anchored = (id: NodeId) => {
      const n = layout.nodes.find((x) => x.id === id);
      return !!n && n.constraint.type !== 'free';
    };
    const hanging = kept.filter(
      (e) => (degree.get(e.a) === 1 && !anchored(e.a)) || (degree.get(e.b) === 1 && !anchored(e.b)),
    );
    if (!hanging.length) break;
    for (const e of hanging) removed.add(e.id);
  }
  layout.edges = layout.edges.filter((e) => !removed.has(e.id));
  const used = new Set<NodeId>();
  for (const e of layout.edges) used.add(e.a).add(e.b);
  layout.nodes = layout.nodes.filter((n) => used.has(n.id));
  return [...removed];
}

/** Dividers shared by the faces of the given panels (the ones to remove to merge them). */
export function sharedEdges(layout: LayoutGraph, live: Rect, panelIds: readonly PanelId[]): EdgeId[] {
  const { faces } = extractFaces(layout, live);
  const ids = assignFaces(layout.panels, faces);
  const chosen = faces.filter((_, i) => panelIds.includes(ids[i]!));
  const count = new Map<EdgeId, number>();
  for (const f of chosen) {
    for (const s of new Set(f.sides)) if (s) count.set(s, (count.get(s) ?? 0) + 1);
  }
  return [...count].filter(([, n]) => n > 1).map(([id]) => id);
}

/** The face of a panel. */
export function panelFace(layout: LayoutGraph, live: Rect, panelId: PanelId): Face | undefined {
  const { faces } = extractFaces(layout, live);
  const ids = assignFaces(layout.panels, faces);
  const i = ids.indexOf(panelId);
  return i >= 0 ? faces[i] : undefined;
}

export type GridAxis = 'rows' | 'columns';

/**
 * Splits a panel into rows or columns sized by `ratios` (e.g. [1, 2, 1]).
 * Cuts are placed by the panel's bounding box. Returns false if the panel is missing.
 */
export function splitGrid(
  layout: LayoutGraph,
  live: Rect,
  panelId: PanelId,
  axis: GridAxis,
  ratios: readonly number[],
): boolean {
  const face = panelFace(layout, live, panelId);
  if (!face) return false;
  const box = boundingBox(face.polygon);
  const total = ratios.reduce((s, r) => s + r, 0);
  const rows = axis === 'rows';
  const dir = rows ? { x: 1, y: 0 } : { x: 0, y: 1 };
  let acc = 0;
  for (const r of ratios.slice(0, -1)) {
    acc += r;
    const f = acc / total;
    // A point on the cut line inside the original face.
    const origin = rows
      ? { x: box.x - 1, y: box.y + box.height * f }
      : { x: box.x + box.width * f, y: box.y - 1 };
    const s = lineCrossings(face.polygon, origin, dir);
    if (s.length < 2) continue;
    const mid = (s[0]! + s[1]!) / 2;
    splitFace(layout, live, add(origin, { x: dir.x * mid, y: dir.y * mid }), dir);
  }
  return true;
}
