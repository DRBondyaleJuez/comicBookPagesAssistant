/**
 * Graph edits shared by the layout commands. All functions work in place, so
 * they can run on Immer drafts, and keep node positions and panels in sync.
 */
import { newId, type EdgeId, type LayoutGraph, type NodeId, type Point, type Rect } from '../../model';
import {
  EPS,
  add,
  distance,
  distanceToPolygon,
  lerp,
  lineCrossings,
  polygonContains,
  projectT,
  scale,
} from '../../geometry/vec';
import { extractFaces, type Face } from './faces';
import { syncPanels, type OldPanel, type PanelMatch } from './identity';
import { applyConstraints, borderT, nearestSide } from './solve';
import { snapshotPanels } from './compute';

/** Distance (mm) within which a split end reuses an existing node or corner. */
export const NODE_SNAP = 0.5;

/** Re-solves nodes and rebuilds panels after an edit. */
export function relayout(layout: LayoutGraph, live: Rect, before: readonly OldPanel[]): PanelMatch {
  applyConstraints(layout, live);
  const { faces } = extractFaces(layout, live);
  return syncPanels(
    layout,
    faces.map((f) => f.polygon),
    before,
  );
}

/** The face containing a point, if any. */
export function faceAt(layout: LayoutGraph, live: Rect, p: Point): Face | undefined {
  return extractFaces(layout, live).faces.find((f) => polygonContains(f.polygon, p));
}

/**
 * The chord of a face along a line through `through` with direction `dir`:
 * the nearest boundary crossings on either side of the point.
 */
export function chordThrough(face: Face, through: Point, dir: Point): [Point, Point] | null {
  if (!polygonContains(face.polygon, through)) return null;
  const s = lineCrossings(face.polygon, through, dir);
  const before = s.filter((v) => v < -EPS).at(-1);
  const after = s.find((v) => v > EPS);
  if (before === undefined || after === undefined) return null;
  return [add(through, scale(dir, before)), add(through, scale(dir, after))];
}

/**
 * The node for a point on a face's boundary: an existing node or corner nearby,
 * a new border node, or a new T-junction on the edge the point lies on.
 */
export function attachToBoundary(
  layout: LayoutGraph,
  live: Rect,
  face: Face,
  p: Point,
  positions: Map<NodeId, Point>,
): NodeId {
  const k = face.polygon.length;
  let side = 0;
  let best = Infinity;
  for (let i = 0; i < k; i++) {
    const v = face.polygon[i]!;
    const id = face.vertices[i]!;
    if (distance(v, p) <= NODE_SNAP) {
      if (!id.startsWith('corner_')) return id as NodeId;
      return addBorderNode(layout, live, v);
    }
    const a = face.polygon[i]!;
    const b = face.polygon[(i + 1) % k]!;
    const t = Math.min(1, Math.max(0, projectT(p, a, b)));
    const d = distance(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (d < best) {
      best = d;
      side = i;
    }
  }
  const edgeId = face.sides[side];
  if (!edgeId) return addBorderNode(layout, live, p);
  const host = layout.edges.find((e) => e.id === edgeId)!;
  const t = projectT(p, positions.get(host.a)!, positions.get(host.b)!);
  const id = newId('node');
  layout.nodes.push({
    id,
    x: p.x,
    y: p.y,
    constraint: { type: 'edge', edgeId, t: Math.min(1, Math.max(0, t)) },
    locked: false,
  });
  return id;
}

function addBorderNode(layout: LayoutGraph, live: Rect, p: Point): NodeId {
  const side = nearestSide(live, p);
  const id = newId('node');
  layout.nodes.push({
    id,
    x: p.x,
    y: p.y,
    constraint: { type: 'border', side, t: borderT(live, side, p) },
    locked: false,
  });
  return id;
}

export interface SplitResult {
  edgeId: EdgeId;
  nodeIds: [NodeId, NodeId];
  match: PanelMatch;
}

/**
 * Cuts the face under `through` along `dir` with a new divider that runs
 * from boundary to boundary. Returns null when there is no face there.
 */
export function splitFace(layout: LayoutGraph, live: Rect, through: Point, dir: Point): SplitResult | null {
  const before = snapshotPanels(layout, live);
  const { faces, graph } = extractFaces(layout, live);
  const face = faces.find((f) => polygonContains(f.polygon, through));
  if (!face) return null;
  const chord = chordThrough(face, through, dir);
  if (!chord || distance(chord[0], chord[1]) < NODE_SNAP * 2) return null;
  // A cut that runs along the face's own outline would overlap a divider.
  if (distanceToPolygon(face.polygon, lerp(chord[0], chord[1], 0.5)) < NODE_SNAP) return null;
  const a = attachToBoundary(layout, live, face, chord[0], graph.positions);
  const b = attachToBoundary(layout, live, face, chord[1], graph.positions);
  if (a === b) return null;
  const edgeId = newId('edge');
  layout.edges.push({ id: edgeId, a, b });
  const match = relayout(layout, live, before);
  return { edgeId, nodeIds: [a, b], match };
}
