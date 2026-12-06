/**
 * Line-mode edits: drawing divider paths that attach to the border, to other
 * dividers (T-junctions) and to existing nodes, and editing single nodes. All
 * functions work in place (Immer drafts included); callers re-solve and
 * validate afterwards.
 */
import { newId, type EdgeId, type LayoutGraph, type NodeId, type Point, type Rect } from '../../model';
import { closestOnSegment, distance, projectT, segmentIntersection } from '../../geometry/vec';
import { removeEdges } from './moves';
import { borderT, nearestSide, solveNodes } from './solve';

export type AttachKind = 'node' | 'border' | 'edge' | 'free';

export interface Attachment {
  kind: AttachKind;
  /** Where the point lands after snapping. */
  point: Point;
  nodeId?: NodeId;
  edgeId?: EdgeId;
  /** Parameter along the host edge, for `edge`. */
  t?: number;
}

/** Keeps new T-junctions off their host edge's ends. */
const T_MARGIN = 0.001;

/** Distance from a point to the live-area outline, with the closest outline point. */
function toBorder(live: Rect, p: Point): { dist: number; point: Point } {
  const x = Math.min(live.x + live.width, Math.max(live.x, p.x));
  const y = Math.min(live.y + live.height, Math.max(live.y, p.y));
  const inside = p.x >= live.x && p.x <= live.x + live.width && p.y >= live.y && p.y <= live.y + live.height;
  if (!inside) return { dist: distance(p, { x, y }), point: { x, y } };
  const options = [
    { dist: p.y - live.y, point: { x: p.x, y: live.y } },
    { dist: live.y + live.height - p.y, point: { x: p.x, y: live.y + live.height } },
    { dist: p.x - live.x, point: { x: live.x, y: p.y } },
    { dist: live.x + live.width - p.x, point: { x: live.x + live.width, y: p.y } },
  ];
  return options.reduce((a, b) => (b.dist < a.dist ? b : a));
}

/**
 * What a point attaches to, within `snap` mm: an existing node first, then the
 * border, then a divider; otherwise a free point (clamped into the live area).
 */
export function attachmentAt(
  layout: LayoutGraph,
  live: Rect,
  p: Point,
  snap: number,
  positions: Map<NodeId, Point> = solveNodes(layout, live),
): Attachment {
  let node: { id: NodeId; d: number } | null = null;
  for (const [id, q] of positions) {
    const d = distance(p, q);
    if (d <= snap && (!node || d < node.d)) node = { id, d };
  }
  if (node) return { kind: 'node', point: positions.get(node.id)!, nodeId: node.id };

  const border = toBorder(live, p);
  let edge: { id: EdgeId; d: number; point: Point; t: number } | null = null;
  for (const e of layout.edges) {
    const a = positions.get(e.a);
    const b = positions.get(e.b);
    if (!a || !b) continue;
    const hit = closestOnSegment(p, a, b);
    if (hit.dist <= snap && (!edge || hit.dist < edge.d))
      edge = { id: e.id, d: hit.dist, point: hit.point, t: hit.t };
  }
  if (border.dist <= snap && (!edge || border.dist <= edge.d)) return { kind: 'border', point: border.point };
  if (edge) {
    return {
      kind: 'edge',
      point: edge.point,
      edgeId: edge.id,
      t: Math.min(1 - T_MARGIN, Math.max(T_MARGIN, edge.t)),
    };
  }
  const inside = p.x > live.x && p.x < live.x + live.width && p.y > live.y && p.y < live.y + live.height;
  return { kind: 'free', point: inside ? { ...p } : border.point };
}

/** Creates (or reuses) the node for an attachment. */
function nodeFor(layout: LayoutGraph, live: Rect, a: Attachment, positions: Map<NodeId, Point>): NodeId {
  if (a.kind === 'node') return a.nodeId!;
  const id = newId('node');
  const p = a.point;
  if (a.kind === 'border') {
    const side = nearestSide(live, p);
    layout.nodes.push({
      id,
      x: p.x,
      y: p.y,
      constraint: { type: 'border', side, t: borderT(live, side, p) },
      locked: false,
    });
  } else if (a.kind === 'edge') {
    layout.nodes.push({
      id,
      x: p.x,
      y: p.y,
      constraint: { type: 'edge', edgeId: a.edgeId!, t: a.t! },
      locked: false,
    });
  } else {
    layout.nodes.push({ id, x: p.x, y: p.y, constraint: { type: 'free' }, locked: false });
  }
  positions.set(id, { ...p });
  return id;
}

export interface PathResult {
  nodeIds: NodeId[];
  edgeIds: EdgeId[];
}

/**
 * Adds a polyline of dividers through `points`. Each point snaps to a node,
 * the border or a divider within `snap` mm; where a new segment crosses an
 * existing divider, a T-junction node is added on that divider so the two meet.
 */
export function addPath(layout: LayoutGraph, live: Rect, points: readonly Point[], snap: number): PathResult {
  const positions = solveNodes(layout, live);
  const existing = [...layout.edges];
  const chain: NodeId[] = [];
  for (const p of points) {
    const id = nodeFor(layout, live, attachmentAt(layout, live, p, snap, positions), positions);
    if (chain.at(-1) !== id) chain.push(id);
  }

  const nodeIds = [...chain];
  const edgeIds: EdgeId[] = [];
  for (let i = 0; i + 1 < chain.length; i++) {
    const from = chain[i]!;
    const to = chain[i + 1]!;
    const a = positions.get(from)!;
    const b = positions.get(to)!;
    const hostOf = (id: NodeId) => {
      const c = layout.nodes.find((n) => n.id === id)?.constraint;
      return c?.type === 'edge' ? c.edgeId : null;
    };
    // Existing dividers this segment crosses, in order along it.
    const stops: { s: number; node: NodeId }[] = [];
    for (const e of existing) {
      if ([e.a, e.b].includes(from) || [e.a, e.b].includes(to)) continue;
      if (hostOf(from) === e.id || hostOf(to) === e.id) continue;
      const ea = positions.get(e.a);
      const eb = positions.get(e.b);
      if (!ea || !eb) continue;
      const hit = segmentIntersection(a, b, ea, eb);
      if (!hit || hit.t <= 1e-6 || hit.t >= 1 - 1e-6) continue;
      const near = attachmentAt(layout, live, hit.point, snap / 4, positions);
      const node =
        near.kind === 'node' && near.nodeId !== from && near.nodeId !== to
          ? near.nodeId!
          : nodeFor(
              layout,
              live,
              {
                kind: 'edge',
                point: hit.point,
                edgeId: e.id,
                t: Math.min(1 - T_MARGIN, Math.max(T_MARGIN, hit.u)),
              },
              positions,
            );
      if (!stops.some((x) => x.node === node)) stops.push({ s: hit.t, node });
      if (!nodeIds.includes(node)) nodeIds.push(node);
    }
    stops.sort((x, y) => x.s - y.s);
    const run = [from, ...stops.map((x) => x.node), to];
    for (let k = 0; k + 1 < run.length; k++) {
      const id = newId('edge');
      layout.edges.push({ id, a: run[k]!, b: run[k + 1]! });
      edgeIds.push(id);
    }
  }
  return { nodeIds, edgeIds };
}

/** Moves the T-junctions on `from` onto `to` (keeping their positions as well as possible). */
function rehost(
  layout: LayoutGraph,
  positions: Map<NodeId, Point>,
  from: EdgeId,
  to: { id: EdgeId; a: Point; b: Point },
) {
  for (const n of layout.nodes) {
    if (n.constraint.type === 'edge' && n.constraint.edgeId === from) {
      const p = positions.get(n.id)!;
      n.constraint = {
        type: 'edge',
        edgeId: to.id,
        t: Math.min(1 - T_MARGIN, Math.max(T_MARGIN, projectT(p, to.a, to.b))),
      };
    }
  }
}

/**
 * Turns a T-junction into a free corner: its host divider is split in two at
 * the node, so dragging the node now bends the divider.
 */
export function detachNode(layout: LayoutGraph, live: Rect, nodeId: NodeId): boolean {
  const node = layout.nodes.find((n) => n.id === nodeId);
  if (!node || node.constraint.type !== 'edge') return false;
  const host = layout.edges.find((e) => e.id === (node.constraint as { edgeId: EdgeId }).edgeId);
  if (!host) return false;
  const positions = solveNodes(layout, live);
  const p = positions.get(nodeId)!;
  const tN = node.constraint.t;
  const second = {
    id: newId('edge'),
    a: nodeId,
    b: host.b,
    ...(host.gutter !== undefined && { gutter: host.gutter }),
  };
  host.b = nodeId;
  layout.edges.push(second);
  for (const n of layout.nodes) {
    if (n.id === nodeId || n.constraint.type !== 'edge' || n.constraint.edgeId !== host.id) continue;
    const t = n.constraint.t;
    n.constraint =
      t < tN
        ? { type: 'edge', edgeId: host.id, t: t / tN }
        : { type: 'edge', edgeId: second.id, t: (t - tN) / (1 - tN) };
  }
  node.constraint = { type: 'free' };
  node.x = p.x;
  node.y = p.y;
  return true;
}

/**
 * Deletes a node. A corner between exactly two dividers is smoothed away
 * (the two become one straight divider); otherwise its dividers are removed,
 * merging the panels around it.
 */
export function deleteNode(layout: LayoutGraph, live: Rect, nodeId: NodeId): EdgeId[] {
  const node = layout.nodes.find((n) => n.id === nodeId);
  if (!node) return [];
  const incident = layout.edges.filter((e) => e.a === nodeId || e.b === nodeId);
  if (incident.length === 2 && node.constraint.type === 'free') {
    const [e1, e2] = incident as [(typeof incident)[0], (typeof incident)[0]];
    const other1 = e1.a === nodeId ? e1.b : e1.a;
    const other2 = e2.a === nodeId ? e2.b : e2.a;
    if (other1 !== other2) {
      const positions = solveNodes(layout, live);
      const merged = {
        id: e1.id,
        a: other1,
        b: other2,
        ...((e1.gutter ?? e2.gutter) !== undefined && { gutter: e1.gutter ?? e2.gutter }),
      };
      const line = { id: merged.id, a: positions.get(other1)!, b: positions.get(other2)! };
      rehost(layout, positions, e1.id, line);
      rehost(layout, positions, e2.id, line);
      layout.edges = layout.edges.filter((e) => e !== e1 && e !== e2);
      layout.edges.push(merged);
      layout.nodes = layout.nodes.filter((n) => n.id !== nodeId);
      return [e2.id];
    }
  }
  const removed = removeEdges(
    layout,
    live,
    incident.map((e) => e.id),
  );
  layout.nodes = layout.nodes.filter((n) => n.id !== nodeId);
  return removed;
}
