import { z } from 'zod';
import type { Draft } from 'immer';
import { CONTAIN_MARGIN, containFit, containOutline, isContainable, type Containable } from '../../balloons';
import { setElementBox, translateElement } from '../../geometry';
import { polygonContains } from '../../geometry/vec';
import { computePanels, shrinkPolygon, type PanelShape } from '../../layout';
import {
  ContainmentSchema,
  ContainmentTargetSchema,
  ElementIdSchema,
  PageIdSchema,
  findElement,
  type Element,
  type ElementId,
  type LayoutGraph,
  type PageId,
  type PanelId,
  type Point,
  type Project,
  type ProjectSettings,
} from '../../model';
import { registerFixup, type Fixup } from '../store';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

// ---------- panels ----------

const panelCache = new WeakMap<
  LayoutGraph,
  { settings: ProjectSettings; panels: Map<PanelId, PanelShape> }
>();

/** The page's panel outlines by id (cached per layout and settings object). */
function panelsOf(layout: LayoutGraph, settings: ProjectSettings): Map<PanelId, PanelShape> {
  const hit = panelCache.get(layout);
  if (hit && hit.settings === settings) return hit.panels;
  const panels = new Map(computePanels(layout, settings).map((p) => [p.id, p]));
  panelCache.set(layout, { settings, panels });
  return panels;
}

/** The panel a point is in: inside its outline, or else in its gutter-padded face. */
export function panelUnder(panels: ReadonlyMap<PanelId, PanelShape>, p: Point): PanelId | null {
  for (const shape of panels.values()) if (polygonContains(shape.polygon, p)) return shape.id;
  for (const shape of panels.values()) if (polygonContains(shape.face, p)) return shape.id;
  return null;
}

function bounds(poly: readonly Point[]) {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const p of poly) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

const center = (e: { x: number; y: number; width: number; height: number }): Point => ({
  x: e.x + e.width / 2,
  y: e.y + e.height / 2,
});

const moved = (a: Containable, b: Containable) =>
  a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height || a.rotation !== b.rotation;

/**
 * Where a contained element must go inside its panel: the move (and the
 * scale, if it is too big) that keeps its outline within the panel's margin.
 */
export function containPlacement(
  e: Containable,
  panel: PanelShape,
  offset: Point = { x: 0, y: 0 },
): { move: Point; scale: number } | null {
  const area = shrinkPolygon(panel.polygon, CONTAIN_MARGIN) ?? panel.polygon;
  const outline = containOutline(e).map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
  const c = center(e);
  return containFit(outline, area, { x: c.x + offset.x, y: c.y + offset.y });
}

interface Placement {
  pageId: PageId;
  id: ElementId;
  /** Move with the panel (tails too). */
  follow: Point;
  /** Move to stay inside (the body only: tails keep pointing at the speaker). */
  clamp: Point;
  scale: number;
  panel: PanelId | null;
}

/**
 * Keeps balloons and text in their panels. An element that moved, resized or
 * changed mode attaches to the panel under its center; one that did not
 * follows its panel when the layout changes, keeping its place relative to
 * the panel's bounds. Contained ones are then kept inside the panel.
 */
export const followPanels: Fixup = (next, previous, affected) => {
  const pageIds = affected.settings ? (Object.keys(next.pages) as PageId[]) : affected.pages;
  const placements: Placement[] = [];
  for (const pageId of pageIds) {
    const page = next.pages[pageId];
    if (!page) continue;
    const before = previous.pages[pageId];
    let panels: Map<PanelId, PanelShape> | null = null;
    let oldPanels: Map<PanelId, PanelShape> | null = null;
    for (const e of page.elements) {
      if (!isContainable(e)) continue;
      if (e.containment === 'float') {
        if (e.containerPanelId)
          placements.push({ pageId, id: e.id, follow: zero, clamp: zero, scale: 1, panel: null });
        continue;
      }
      const was = before?.elements.find((x) => x.id === e.id);
      const old = was && isContainable(was) ? was : undefined;
      if (old === e && !affected.settings && page.layout === before?.layout) continue;
      panels ??= panelsOf(page.layout, next.settings);
      let panel = e.containerPanelId ?? null;
      let follow = zero;
      if (!old || moved(old, e) || old.containment !== e.containment || !panel) {
        panel = panelUnder(panels, center(e));
      } else {
        oldPanels ??= before ? panelsOf(before.layout, previous.settings) : new Map();
        const from = old.containerPanelId ? oldPanels.get(old.containerPanelId) : undefined;
        const to = panels.get(panel);
        if (!to) {
          panel = panelUnder(panels, center(e));
        } else if (from && from !== to) {
          const a = bounds(from.polygon);
          const b = bounds(to.polygon);
          const c = center(e);
          const u = a.width > 0 ? (c.x - a.x) / a.width : 0.5;
          const v = a.height > 0 ? (c.y - a.y) / a.height : 0.5;
          follow = { x: b.x + u * b.width - c.x, y: b.y + v * b.height - c.y };
        } else if (from === to) {
          continue;
        }
      }
      let clamp = zero;
      let scale = 1;
      const shape = panel ? panels.get(panel) : undefined;
      if (e.containment === 'contain' && shape) {
        const fit = containPlacement(e, shape, follow);
        if (fit) {
          clamp = fit.move;
          scale = fit.scale;
        }
      }
      const tiny = (p: Point) => Math.abs(p.x) < 1e-6 && Math.abs(p.y) < 1e-6;
      if (tiny(follow) && tiny(clamp) && scale === 1 && panel === (e.containerPanelId ?? null)) continue;
      placements.push({ pageId, id: e.id, follow, clamp, scale, panel });
    }
  }
  if (!placements.length) return null;
  return (draft) => {
    for (const p of placements) {
      const e = draft.pages[p.pageId]?.elements.find((x) => x.id === p.id) as Draft<Containable> | undefined;
      if (!e) continue;
      if (p.panel) e.containerPanelId = p.panel;
      else delete e.containerPanelId;
      if (p.follow.x || p.follow.y) translateElement(e as Element, p.follow.x, p.follow.y);
      if (p.scale !== 1) {
        const c = center(e);
        const w = e.width * p.scale;
        const h = e.height * p.scale;
        setElementBox(e as Element, { x: c.x - w / 2, y: c.y - h / 2, width: w, height: h });
        // Its text now shrinks to fit the smaller box.
        if (e.type === 'balloon') e.autoSize = false;
        else e.autoFit = 'shrinkText';
      }
      e.x += p.clamp.x;
      e.y += p.clamp.y;
    }
  };
};

const zero: Point = { x: 0, y: 0 };

registerFixup(followPanels);

// ---------- commands ----------

/** Sets how balloons and text sit in panels: float above, stay inside, or be clipped by the edge. */
export const setContainment = defineCommand({
  type: 'element.setContainment',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    containment: ContainmentSchema,
  }),
  label: (p) =>
    p.containment === 'float'
      ? 'Float above panels'
      : p.containment === 'contain'
        ? 'Keep inside panel'
        : 'Clip by panel',
  apply: (draft, { pageId, ids, containment }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) {
      const found = findElement(page.elements as Element[], id);
      if (!found) throw new CommandError('not-found', `Element ${id} does not exist`);
      const e = found.element;
      if (!isContainable(e)) {
        throw new CommandError(
          'not-containable',
          `Element ${id} is not a balloon or text`,
          'Only balloons and text sit in panels.',
        );
      }
      if (!page.elements.some((x) => x.id === id) && containment !== 'float') {
        throw new CommandError(
          'grouped',
          'Grouped elements cannot be attached to panels',
          'Ungroup it first.',
        );
      }
      (e as Draft<Containable>).containment = containment;
    }
  },
});

/** Sets how new balloons of a kind (or new text) are placed; null goes back to the built-in default. */
export const setContainmentDefault = defineCommand({
  type: 'project.setContainmentDefault',
  payload: z.object({ target: ContainmentTargetSchema, containment: ContainmentSchema.nullable() }),
  label: () => 'Change placement default',
  apply: (draft: Draft<Project>, { target, containment }) => {
    if (containment) draft.containmentDefaults[target] = containment;
    else delete draft.containmentDefaults[target];
  },
});

export const containmentCommands = [setContainment, setContainmentDefault];
