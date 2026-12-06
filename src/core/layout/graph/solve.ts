/**
 * Node positions from constraints. Free nodes keep their stored position,
 * border nodes sit on the live-area border at parameter t, and edge nodes
 * (T-junctions) sit on their host edge at parameter t. Edge nodes depend on
 * the host edge's end nodes, which may themselves be T-junctions, so nodes are
 * resolved in dependency order.
 */
import type {
  BorderSide,
  EdgeId,
  LayoutEdge,
  LayoutGraph,
  LayoutNode,
  NodeId,
  Point,
  Rect,
} from '../../model';
import { lerp } from '../../geometry/vec';

export class LayoutError extends Error {
  constructor(
    message: string,
    readonly ids: string[] = [],
  ) {
    super(message);
    this.name = 'LayoutError';
  }
}

/** Point on the live-area border. Top and bottom run left→right, left and right top→bottom. */
export function borderPoint(live: Rect, side: BorderSide, t: number): Point {
  switch (side) {
    case 'top':
      return { x: live.x + live.width * t, y: live.y };
    case 'bottom':
      return { x: live.x + live.width * t, y: live.y + live.height };
    case 'left':
      return { x: live.x, y: live.y + live.height * t };
    case 'right':
      return { x: live.x + live.width, y: live.y + live.height * t };
  }
}

/** Parameter t of a point projected onto a border side, clamped to [0, 1]. */
export function borderT(live: Rect, side: BorderSide, p: Point): number {
  const horizontal = side === 'top' || side === 'bottom';
  const t = horizontal
    ? live.width > 0
      ? (p.x - live.x) / live.width
      : 0
    : live.height > 0
      ? (p.y - live.y) / live.height
      : 0;
  return Math.min(1, Math.max(0, t));
}

/** The border side closest to a point. */
export function nearestSide(live: Rect, p: Point): BorderSide {
  const d: [BorderSide, number][] = [
    ['top', Math.abs(p.y - live.y)],
    ['bottom', Math.abs(p.y - live.y - live.height)],
    ['left', Math.abs(p.x - live.x)],
    ['right', Math.abs(p.x - live.x - live.width)],
  ];
  return d.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
}

/** Ids of the nodes a node's position depends on. */
export function nodeDependencies(node: LayoutNode, edges: ReadonlyMap<EdgeId, LayoutEdge>): NodeId[] {
  if (node.constraint.type !== 'edge') return [];
  const host = edges.get(node.constraint.edgeId);
  return host ? [host.a, host.b] : [];
}

/**
 * Nodes in an order where every node comes after the nodes it depends on.
 * Throws a LayoutError naming the nodes of a dependency cycle.
 */
export function solveOrder(layout: LayoutGraph): LayoutNode[] {
  const edges = new Map(layout.edges.map((e) => [e.id, e]));
  const nodes = new Map(layout.nodes.map((n) => [n.id, n]));
  const state = new Map<NodeId, 1 | 2>();
  const order: LayoutNode[] = [];
  const stack: NodeId[] = [];

  const visit = (id: NodeId) => {
    const s = state.get(id);
    if (s === 2) return;
    if (s === 1) {
      const cycle = stack.slice(stack.indexOf(id));
      throw new LayoutError('Nodes depend on each other in a loop', cycle);
    }
    const node = nodes.get(id);
    if (!node) return;
    state.set(id, 1);
    stack.push(id);
    for (const dep of nodeDependencies(node, edges)) visit(dep);
    stack.pop();
    state.set(id, 2);
    order.push(node);
  };
  for (const n of layout.nodes) visit(n.id);
  return order;
}

/** Resolved positions of every node. Throws a LayoutError on dependency cycles. */
export function solveNodes(layout: LayoutGraph, live: Rect): Map<NodeId, Point> {
  const edges = new Map(layout.edges.map((e) => [e.id, e]));
  const pos = new Map<NodeId, Point>();
  for (const n of solveOrder(layout)) {
    const c = n.constraint;
    if (c.type === 'border') pos.set(n.id, borderPoint(live, c.side, c.t));
    else if (c.type === 'edge') {
      const host = edges.get(c.edgeId);
      const a = host && pos.get(host.a);
      const b = host && pos.get(host.b);
      pos.set(n.id, a && b ? lerp(a, b, c.t) : { x: n.x, y: n.y });
    } else pos.set(n.id, { x: n.x, y: n.y });
  }
  return pos;
}

/** Writes solved positions into the nodes (in place, so it works on Immer drafts). */
export function applyConstraints(layout: LayoutGraph, live: Rect): void {
  const pos = solveNodes(layout, live);
  for (const n of layout.nodes) {
    const p = pos.get(n.id);
    if (p) {
      n.x = p.x;
      n.y = p.y;
    }
  }
}

/** True when `nodeId` (directly or through other T-junctions) depends on `on`. */
export function dependsOn(layout: LayoutGraph, nodeId: NodeId, on: NodeId): boolean {
  const edges = new Map(layout.edges.map((e) => [e.id, e]));
  const nodes = new Map(layout.nodes.map((n) => [n.id, n]));
  const seen = new Set<NodeId>();
  const walk = (id: NodeId): boolean => {
    if (id === on) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    const n = nodes.get(id);
    return !!n && nodeDependencies(n, edges).some(walk);
  };
  const start = nodes.get(nodeId);
  return !!start && nodeDependencies(start, edges).some(walk);
}
