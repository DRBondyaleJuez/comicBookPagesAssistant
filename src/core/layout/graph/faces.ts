/**
 * Face extraction. The live-area rectangle is the outer boundary; layout edges
 * are split at the T-junction nodes that sit on them, the border is split at
 * border nodes, and the bounded faces of the resulting planar graph (traced
 * with a half-edge walk) are the panel regions. Works for any edge angle.
 */
import type { EdgeId, LayoutGraph, NodeId, Point, Rect } from '../../model';
import { EPS, angleOf, distance, signedArea, sub } from '../../geometry/vec';
import { solveNodes } from './solve';

/** A vertex is a layout node or one of the four live-area corners. */
export type VertexId = NodeId | `corner_${0 | 1 | 2 | 3}`;

export interface GraphSegment {
  a: VertexId;
  b: VertexId;
  /** The layout edge this piece belongs to, or null for the live-area border. */
  edgeId: EdgeId | null;
}

export interface PlanarGraph {
  vertices: Map<VertexId, Point>;
  segments: GraphSegment[];
  /** Node positions solved from constraints. */
  positions: Map<NodeId, Point>;
}

export interface Face {
  /** Clockwise on screen. */
  polygon: Point[];
  vertices: VertexId[];
  /** sides[i] runs from polygon[i] to polygon[i + 1]. */
  sides: (EdgeId | null)[];
  area: number;
}

export interface FaceResult {
  faces: Face[];
  graph: PlanarGraph;
  /** Edges removed because one of their ends leads nowhere. */
  dangling: EdgeId[];
  /** Edges not connected to the border. */
  detached: EdgeId[];
}

/** Position of a point along the live-area perimeter, clockwise from the top-left corner. */
function perimeterParam(live: Rect, p: Point): number {
  const { x, y, width: w, height: h } = live;
  const d = [
    [Math.abs(p.y - y), p.x - x],
    [Math.abs(p.x - x - w), w + (p.y - y)],
    [Math.abs(p.y - y - h), w + h + (x + w - p.x)],
    [Math.abs(p.x - x), 2 * w + h + (y + h - p.y)],
  ] as const;
  let best = d[0];
  for (const c of d) if (c[0] < best[0]) best = c;
  const perimeter = 2 * (w + h);
  return ((best[1] % perimeter) + perimeter) % perimeter;
}

export function buildPlanarGraph(layout: LayoutGraph, live: Rect): PlanarGraph {
  const positions = solveNodes(layout, live);
  const vertices = new Map<VertexId, Point>();
  const segments: GraphSegment[] = [];

  // Border: corners plus border nodes, ordered clockwise around the perimeter.
  const corners: Point[] = [
    { x: live.x, y: live.y },
    { x: live.x + live.width, y: live.y },
    { x: live.x + live.width, y: live.y + live.height },
    { x: live.x, y: live.y + live.height },
  ];
  const ring: { id: VertexId; s: number }[] = [];
  const borderNodes = layout.nodes.filter((n) => n.constraint.type === 'border');
  corners.forEach((c, i) => {
    if (borderNodes.some((n) => distance(positions.get(n.id)!, c) <= EPS * 10)) return;
    const id = `corner_${i}` as VertexId;
    vertices.set(id, c);
    ring.push({ id, s: perimeterParam(live, c) });
  });
  for (const n of borderNodes) {
    const p = positions.get(n.id)!;
    vertices.set(n.id, p);
    ring.push({ id: n.id, s: perimeterParam(live, p) });
  }
  ring.sort((a, b) => a.s - b.s);
  for (let i = 0; i < ring.length; i++) {
    segments.push({ a: ring[i]!.id, b: ring[(i + 1) % ring.length]!.id, edgeId: null });
  }

  // Interior edges, split at the T-junctions that sit on them.
  const onEdge = new Map<EdgeId, { id: NodeId; t: number }[]>();
  for (const n of layout.nodes) {
    vertices.set(n.id, positions.get(n.id)!);
    if (n.constraint.type === 'edge') {
      const list = onEdge.get(n.constraint.edgeId) ?? [];
      list.push({ id: n.id, t: n.constraint.t });
      onEdge.set(n.constraint.edgeId, list);
    }
  }
  for (const e of layout.edges) {
    if (!positions.has(e.a) || !positions.has(e.b) || e.a === e.b) continue;
    const chain = [
      { id: e.a, t: 0 },
      ...(onEdge.get(e.id) ?? []).sort((p, q) => p.t - q.t),
      { id: e.b, t: 1 },
    ];
    for (let i = 0; i + 1 < chain.length; i++) {
      segments.push({ a: chain[i]!.id, b: chain[i + 1]!.id, edgeId: e.id });
    }
  }
  return { vertices, segments, positions };
}

interface Adjacent {
  to: VertexId;
  seg: number;
  angle: number;
}

export function extractFaces(layout: LayoutGraph, live: Rect): FaceResult {
  const graph = buildPlanarGraph(layout, live);
  const { vertices } = graph;

  // Drop degenerate and duplicate segments.
  const seen = new Set<string>();
  let segs = graph.segments.filter((s) => {
    if (s.a === s.b || distance(vertices.get(s.a)!, vertices.get(s.b)!) <= EPS) return false;
    const key = s.a < s.b ? `${s.a}|${s.b}` : `${s.b}|${s.a}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Prune dangling ends until every vertex has at least two segments.
  const dangling = new Set<EdgeId>();
  for (;;) {
    const degree = new Map<VertexId, number>();
    for (const s of segs) {
      degree.set(s.a, (degree.get(s.a) ?? 0) + 1);
      degree.set(s.b, (degree.get(s.b) ?? 0) + 1);
    }
    const keep = segs.filter((s) => degree.get(s.a)! > 1 && degree.get(s.b)! > 1);
    if (keep.length === segs.length) break;
    for (const s of segs) if (!keep.includes(s) && s.edgeId) dangling.add(s.edgeId);
    segs = keep;
  }

  // Keep only what is connected to the border.
  const adjacency = new Map<VertexId, Adjacent[]>();
  segs.forEach((s, i) => {
    const pa = vertices.get(s.a)!;
    const pb = vertices.get(s.b)!;
    (adjacency.get(s.a) ?? adjacency.set(s.a, []).get(s.a)!).push({
      to: s.b,
      seg: i,
      angle: angleOf(sub(pb, pa)),
    });
    (adjacency.get(s.b) ?? adjacency.set(s.b, []).get(s.b)!).push({
      to: s.a,
      seg: i,
      angle: angleOf(sub(pa, pb)),
    });
  });
  const start = segs.find((s) => s.edgeId === null)?.a;
  const reached = new Set<VertexId>();
  const queue: VertexId[] = start ? [start] : [];
  while (queue.length) {
    const v = queue.pop()!;
    if (reached.has(v)) continue;
    reached.add(v);
    for (const n of adjacency.get(v) ?? []) queue.push(n.to);
  }
  const detached = new Set<EdgeId>();
  for (const s of segs) if (!reached.has(s.a) && s.edgeId) detached.add(s.edgeId);
  for (const list of adjacency.values()) list.sort((p, q) => p.angle - q.angle);

  // Half-edge walk: from u→v take the neighbour of v just before u in angular
  // order, which keeps the face on the right (clockwise on screen).
  const used = new Set<string>();
  const faces: Face[] = [];
  for (const [u, list] of adjacency) {
    if (!reached.has(u)) continue;
    for (const first of list) {
      if (used.has(`${u}>${first.to}`)) continue;
      const verts: VertexId[] = [];
      const sides: (EdgeId | null)[] = [];
      let from = u;
      let step = first;
      for (let guard = 0; guard <= segs.length * 2 + 2; guard++) {
        const key = `${from}>${step.to}`;
        if (used.has(key)) break;
        used.add(key);
        verts.push(from);
        sides.push(segs[step.seg]!.edgeId);
        const around = adjacency.get(step.to)!;
        const back = around.findIndex((n) => n.to === from && n.seg === step.seg);
        const next = around[(back - 1 + around.length) % around.length]!;
        from = step.to;
        step = next;
      }
      const polygon = verts.map((v) => vertices.get(v)!);
      const area = signedArea(polygon);
      if (area > EPS) faces.push({ polygon, vertices: verts, sides, area });
    }
  }

  return { faces, graph, dangling: [...dangling], detached: [...detached] };
}
