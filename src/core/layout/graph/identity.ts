/**
 * Stable panel identity. After an edit the faces are new polygons; this maps
 * them back to the panels they came from, so images, balloons and styling stay
 * attached to the right panel.
 */
import { createPanel, newId, type LayoutGraph, type Panel, type PanelId, type Point } from '../../model';
import { interiorPoint, polygonContains } from '../../geometry/vec';
import { overlapArea } from './gutters';

export interface OldPanel {
  id: PanelId;
  seed: Point;
  /** The panel's face before the edit, used when no seed lands in a new face. */
  polygon?: readonly Point[];
}

export interface PanelMatch {
  /** For each new face, the id it keeps or gets. */
  ids: PanelId[];
  /** Ids that did not exist before. */
  created: PanelId[];
  /** Panels that now share one face; `from` ids are gone. */
  merged: { into: PanelId; from: PanelId[] }[];
  /** Panels that were cut in pieces; `into` are the new pieces besides the original. */
  split: { from: PanelId; into: PanelId[] }[];
  /** Old ids that match no face. */
  removed: PanelId[];
}

export function matchPanels(
  oldPanels: readonly OldPanel[],
  faces: readonly (readonly Point[])[],
  makeId: () => PanelId = () => newId('panel'),
): PanelMatch {
  const ids: (PanelId | null)[] = faces.map(() => null);
  const taken = new Set<PanelId>();
  const merged: PanelMatch['merged'] = [];
  const overlap = (panel: OldPanel, face: readonly Point[]) =>
    panel.polygon ? overlapArea(panel.polygon, face) : 0;

  // 1. Seed containment.
  faces.forEach((face, i) => {
    const inside = oldPanels.filter((p) => !taken.has(p.id) && polygonContains(face, p.seed));
    if (!inside.length) return;
    let keep = inside[0]!;
    if (inside.length > 1) {
      let best = -1;
      for (const p of inside) {
        const a = overlap(p, face);
        if (a > best) {
          best = a;
          keep = p;
        }
      }
      merged.push({ into: keep.id, from: inside.filter((p) => p !== keep).map((p) => p.id) });
    }
    ids[i] = keep.id;
    for (const p of inside) taken.add(p.id);
  });

  // 2. Faces without a seed: the old panel they overlap most, best overlaps first.
  const created: PanelId[] = [];
  const splits = new Map<PanelId, PanelId[]>();
  const pairs: { face: number; panel: OldPanel; area: number }[] = [];
  const bestOf = new Map<number, OldPanel>();
  faces.forEach((face, i) => {
    if (ids[i]) return;
    let top = 0;
    for (const panel of oldPanels) {
      const area = overlap(panel, face);
      if (area <= 0) continue;
      pairs.push({ face: i, panel, area });
      if (area > top) {
        top = area;
        bestOf.set(i, panel);
      }
    }
  });
  pairs.sort((a, b) => b.area - a.area);
  for (const { face, panel } of pairs) {
    if (ids[face] || taken.has(panel.id)) continue;
    ids[face] = panel.id;
    taken.add(panel.id);
  }
  faces.forEach((_, i) => {
    if (ids[i]) return;
    const id = makeId();
    ids[i] = id;
    created.push(id);
    const parent = bestOf.get(i);
    if (parent) splits.set(parent.id, [...(splits.get(parent.id) ?? []), id]);
  });

  const mergedAway = new Set(merged.flatMap((m) => m.from));
  return {
    ids: ids as PanelId[],
    created,
    merged,
    split: [...splits].map(([from, into]) => ({ from, into })),
    removed: oldPanels.filter((p) => !taken.has(p.id) && !mergedAway.has(p.id)).map((p) => p.id),
  };
}

/**
 * Updates `layout.panels` (in place) to one panel per face: matched panels keep
 * their data and get a fresh seed, split-off pieces copy their parent's style,
 * and panels without a face are dropped.
 */
export function syncPanels(
  layout: LayoutGraph,
  faces: readonly (readonly Point[])[],
  before: readonly OldPanel[],
): PanelMatch {
  const match = matchPanels(before, faces);
  const old = new Map(layout.panels.map((p) => [p.id, p]));
  const parentOf = new Map<PanelId, PanelId>();
  for (const s of match.split) for (const id of s.into) parentOf.set(id, s.from);

  const next: Panel[] = faces.map((face, i) => {
    const id = match.ids[i]!;
    const seed = interiorPoint(face);
    const existing = old.get(id);
    if (existing) return { ...existing, seed };
    const parent = old.get(parentOf.get(id) ?? ('' as PanelId));
    return createPanel(seed, {
      id,
      ...(parent && {
        border: { ...parent.border, dash: [...parent.border.dash] },
        borderEffect: { ...parent.borderEffect },
        cornerRadius: parent.cornerRadius,
        extent: { ...parent.extent },
      }),
    });
  });
  // Keep the previous order for surviving panels; new ones go after their parent.
  const rank = new Map(layout.panels.map((p, i) => [p.id, i]));
  const key = (p: Panel) => rank.get(p.id) ?? (rank.get(parentOf.get(p.id) ?? ('' as PanelId)) ?? 1e9) + 0.5;
  next.sort((a, b) => key(a) - key(b));
  layout.panels = next;
  return match;
}
