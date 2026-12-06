import type { LayoutGraph, NodeId, PanelId, Point, Rect } from '../../model';
import { polygonContains } from '../../geometry/vec';
import { extractFaces, type Face } from './faces';
import { gutterRegion, insetFace } from './gutters';
import type { OldPanel } from './identity';
import { LayoutError } from './solve';

export interface PanelShape {
  id: PanelId;
  /** The panel outline after gutters, clockwise, in page mm. */
  polygon: Point[];
  /** The whole face the panel sits in (gutters included). */
  face: Point[];
  /** Which layout edge each face side belongs to (null for the border). */
  sides: Face['sides'];
}

export interface LayoutResult {
  faces: Face[];
  panels: PanelShape[];
  positions: Map<NodeId, Point>;
  /** Set when the layout could not be solved. */
  error?: LayoutError;
}

/** Which face each panel belongs to: seed containment, then leftovers in order. */
export function assignFaces(
  panels: readonly { id: PanelId; seed: Point }[],
  faces: readonly Face[],
): (PanelId | null)[] {
  const ids: (PanelId | null)[] = faces.map(() => null);
  const used = new Set<PanelId>();
  faces.forEach((f, i) => {
    const p = panels.find((x) => !used.has(x.id) && polygonContains(f.polygon, x.seed));
    if (p) {
      ids[i] = p.id;
      used.add(p.id);
    }
  });
  const rest = panels.filter((p) => !used.has(p.id));
  ids.forEach((id, i) => {
    if (!id && rest.length) ids[i] = rest.shift()!.id;
  });
  return ids;
}

const cache = new WeakMap<LayoutGraph, { key: string; result: LayoutResult }>();

/**
 * Faces and gutter-inset panel outlines for a layout. Results for frozen
 * (store) layouts are cached, since the renderer and thumbnails ask often.
 */
export function computeLayout(layout: LayoutGraph, live: Rect): LayoutResult {
  const key = `${live.x},${live.y},${live.width},${live.height}`;
  const frozen = Object.isFrozen(layout);
  if (frozen) {
    const hit = cache.get(layout);
    if (hit?.key === key) return hit.result;
  }
  let result: LayoutResult;
  try {
    const { faces, graph } = extractFaces(layout, live);
    const gutters = gutterRegion(layout, graph, faces);
    const ids = assignFaces(layout.panels, faces);
    const panels: PanelShape[] = [];
    faces.forEach((face, i) => {
      const id = ids[i];
      const polygon = id && insetFace(face, gutters);
      if (id && polygon) panels.push({ id, polygon, face: face.polygon, sides: face.sides });
    });
    result = { faces, panels, positions: graph.positions };
  } catch (err) {
    if (!(err instanceof LayoutError)) throw err;
    result = { faces: [], panels: [], positions: new Map(), error: err };
  }
  if (frozen) cache.set(layout, { key, result });
  return result;
}

/** Current panels with their faces, to match against after an edit. */
export function snapshotPanels(layout: LayoutGraph, live: Rect): OldPanel[] {
  const { faces } = extractFaces(layout, live);
  const ids = assignFaces(layout.panels, faces);
  return layout.panels.map((p) => {
    const i = ids.indexOf(p.id);
    return { id: p.id, seed: { ...p.seed }, polygon: i >= 0 ? faces[i]!.polygon : undefined };
  });
}
