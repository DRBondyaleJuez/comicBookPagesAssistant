import type { LayoutGraph, Rect } from '../../model';
import { EPS, distance, polygonContains, segmentsCross } from '../../geometry/vec';
import { LayoutError, solveNodes } from './solve';
import { buildPlanarGraph, extractFaces } from './faces';
import { gutterRegion, insetFace } from './gutters';

export type LayoutIssueCode =
  | 'missing-node'
  | 'missing-host'
  | 'self-loop'
  | 'zero-length'
  | 'coincident'
  | 'outside'
  | 'cycle'
  | 'crossing'
  | 'dangling'
  | 'detached'
  | 'small-panel';

export interface LayoutIssue {
  code: LayoutIssueCode;
  message: string;
  ids: string[];
}

export interface ValidateOptions {
  /** Report panels whose gutter-inset shape is narrower than this many mm (0 to skip). */
  minPanelSize?: number;
}

const MIN_EDGE = 0.01;

/** Everything that makes a layout graph unusable. Empty when valid. */
export function validateLayout(
  layout: LayoutGraph,
  live: Rect,
  options: ValidateOptions = {},
): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const issue = (code: LayoutIssueCode, message: string, ...ids: string[]) =>
    issues.push({ code, message, ids });
  const nodeIds = new Set(layout.nodes.map((n) => n.id));

  for (const e of layout.edges) {
    if (!nodeIds.has(e.a) || !nodeIds.has(e.b))
      issue('missing-node', `Edge ${e.id} has a missing node`, e.id);
    else if (e.a === e.b) issue('self-loop', `Edge ${e.id} starts and ends at the same node`, e.id);
  }
  for (const n of layout.nodes) {
    if (n.constraint.type !== 'edge') continue;
    const host = layout.edges.find((e) => e.id === (n.constraint as { edgeId: string }).edgeId);
    if (!host) issue('missing-host', `Node ${n.id} sits on a missing edge`, n.id);
    else if (host.a === n.id || host.b === n.id) issue('cycle', `Node ${n.id} sits on its own edge`, n.id);
  }
  if (issues.length) return issues;

  let positions;
  try {
    positions = solveNodes(layout, live);
  } catch (err) {
    if (err instanceof LayoutError) {
      issue('cycle', err.message, ...err.ids);
      return issues;
    }
    throw err;
  }

  for (const n of layout.nodes) {
    const p = positions.get(n.id)!;
    if (
      p.x < live.x - EPS ||
      p.y < live.y - EPS ||
      p.x > live.x + live.width + EPS ||
      p.y > live.y + live.height + EPS
    ) {
      issue('outside', `Node ${n.id} is outside the live area`, n.id);
    }
  }
  for (const e of layout.edges) {
    if (distance(positions.get(e.a)!, positions.get(e.b)!) < MIN_EDGE)
      issue('zero-length', `Edge ${e.id} has no length`, e.id);
  }
  for (let i = 0; i < layout.nodes.length; i++) {
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const a = layout.nodes[i]!;
      const b = layout.nodes[j]!;
      if (distance(positions.get(a.id)!, positions.get(b.id)!) < MIN_EDGE) {
        issue('coincident', `Nodes ${a.id} and ${b.id} coincide`, a.id, b.id);
      }
    }
  }
  if (issues.length) return issues;

  const graph = buildPlanarGraph(layout, live);
  const segs = graph.segments;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i]!;
      const t = segs[j]!;
      if (!s.edgeId && !t.edgeId) continue;
      if (s.edgeId && s.edgeId === t.edgeId) continue;
      const p = (id: typeof s.a) => graph.vertices.get(id)!;
      if (segmentsCross(p(s.a), p(s.b), p(t.a), p(t.b))) {
        const ids = [s.edgeId, t.edgeId].filter((x): x is NonNullable<typeof x> => !!x);
        if (!issues.some((x) => x.code === 'crossing' && x.ids.join() === ids.join())) {
          issue('crossing', `Dividers cross without a node: ${ids.join(', ')}`, ...ids);
        }
      }
    }
  }
  if (issues.length) return issues;

  const result = extractFaces(layout, live);
  for (const id of result.dangling) issue('dangling', `Edge ${id} ends without connecting`, id);
  for (const id of result.detached) issue('detached', `Edge ${id} is not connected to the border`, id);

  const min = options.minPanelSize ?? 0;
  if (min > 0) {
    const gutters = gutterRegion(layout, result.graph, result.faces);
    result.faces.forEach((face, i) => {
      const panel = insetFace(face, gutters);
      if (!panel || narrowest(panel) < min) {
        const id = layout.panels.find((p) => polygonContains(face.polygon, p.seed))?.id ?? `face ${i + 1}`;
        issue('small-panel', `A panel is smaller than ${min} mm`, id);
      }
    });
  }
  return issues;
}

/** Rough width: twice the area over the perimeter (the width of a long strip, half the side of a square). */
function narrowest(poly: readonly { x: number; y: number }[]): number {
  let perimeter = 0;
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    perimeter += distance(a, b);
    area += a.x * b.y - b.x * a.y;
  }
  return perimeter > 0 ? Math.abs(area) / perimeter : 0;
}
