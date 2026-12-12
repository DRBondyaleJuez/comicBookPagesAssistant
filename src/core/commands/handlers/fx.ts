import { z } from 'zod';
import type { Draft } from 'immer';
import { boundingBox } from '../../geometry';
import { computePanels } from '../../layout';
import {
  BlendModeSchema,
  ColorSchema,
  ElementIdSchema,
  FxEffectSchema,
  PageIdSchema,
  PanelIdSchema,
  bleedRect,
  createFxElement,
  findElement,
  pageRect,
  type Element,
  type ElementId,
  type FxElement,
  type Page,
  type PageId,
  type PanelId,
  type Project,
  type Rect,
} from '../../model';
import { registerFixup, type Fixup } from '../store';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

function requireFx(page: Draft<Page>, id: string): Draft<FxElement> {
  const found = findElement(page.elements as Element[], id);
  if (!found) throw new CommandError('not-found', `Element ${id} is not on page ${page.id}`);
  if (found.element.type !== 'fx') throw new CommandError('not-fx', `Element ${id} is not an effect`);
  return found.element as Draft<FxElement>;
}

/**
 * Adds a comic effect. Given a panel, it covers the panel and is clipped to it;
 * otherwise lines cover the page and textures the bleed. Lines go under the
 * other elements (over the art, under the lettering); textures go on top.
 */
export const addFx = defineCommand({
  type: 'fx.add',
  payload: z.object({
    pageId: PageIdSchema,
    effect: FxEffectSchema,
    panelId: PanelIdSchema.nullable().optional(),
    color: ColorSchema.optional(),
    blendMode: BlendModeSchema.optional(),
    opacity: z.number().min(0).max(1).optional(),
    /** Id for the new element (default: a fresh one). */
    id: ElementIdSchema.optional(),
  }),
  label: (p) =>
    p.effect.kind === 'focus'
      ? 'Add focus lines'
      : p.effect.kind === 'speed'
        ? 'Add speed lines'
        : 'Add texture',
  apply: (draft, { pageId, effect, panelId, color, blendMode, opacity, id }): { id: ElementId } => {
    const page = requirePage(draft, pageId);
    let box = effect.kind === 'texture' ? bleedRect(draft.settings) : pageRect(draft.settings);
    if (panelId) {
      const shape = computePanels(page.layout as Page['layout'], draft.settings).find(
        (s) => s.id === panelId,
      );
      if (!shape) throw new CommandError('not-found', `Panel ${panelId} is not on page ${pageId}`);
      box = boundingBox(shape.polygon);
    }
    const element = createFxElement(box, effect, {
      clipPanelId: panelId ?? null,
      ...(color ? { color } : {}),
      ...(blendMode ? { blendMode } : {}),
      ...(opacity !== undefined ? { opacity } : {}),
      ...(id ? { id } : {}),
    });
    if (findElement(page.elements as Element[], element.id))
      throw new CommandError('duplicate-id', `Element ${element.id} already exists`);
    if (effect.kind === 'texture') page.elements.push(element as Draft<Element>);
    else page.elements.unshift(element as Draft<Element>);
    return { id: element.id };
  },
});

/** Changes an effect's settings, color, blend mode or the panel it is clipped to. */
export const updateFx = defineCommand({
  type: 'fx.update',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    patch: z.object({
      effect: FxEffectSchema.optional(),
      color: ColorSchema.optional(),
      blendMode: BlendModeSchema.optional(),
      clipPanelId: PanelIdSchema.nullable().optional(),
    }),
    merge: z.string().optional(),
  }),
  label: (p) => (p.ids.length > 1 ? 'Edit effects' : 'Edit effect'),
  mergeKey: (p) => (p.merge ? `fx.update:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, patch }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) {
      const fx = requireFx(page, id);
      if (patch.clipPanelId && !page.layout.panels.some((p) => p.id === patch.clipPanelId))
        throw new CommandError('not-found', `Panel ${patch.clipPanelId} is not on page ${pageId}`);
      Object.assign(fx, patch);
    }
  },
});

export const fxCommands = [addFx, updateFx];

function panelBoxes(layout: Page['layout'], settings: Project['settings']): Map<PanelId, Rect> {
  return new Map(computePanels(layout, settings).map((s) => [s.id, boundingBox(s.polygon)] as const));
}

/**
 * Effects clipped to a panel follow it when the layout or page size changes:
 * their box keeps its place relative to the panel's bounds. An effect whose
 * panel is gone stops being clipped.
 */
export const fxFollowPanels: Fixup = (next, previous, affected) => {
  const pageIds = affected.settings ? (Object.keys(next.pages) as PageId[]) : affected.pages;
  const changes: { pageId: PageId; id: ElementId; box: Rect | null }[] = [];
  for (const pageId of pageIds) {
    const page = next.pages[pageId];
    const before = previous.pages[pageId];
    if (!page || !before) continue;
    if (page.layout === before.layout && next.settings === previous.settings) continue;
    const clipped = page.elements.filter((e): e is FxElement => e.type === 'fx' && !!e.clipPanelId);
    if (!clipped.length) continue;
    const now = panelBoxes(page.layout, next.settings);
    const then = panelBoxes(before.layout, previous.settings);
    for (const e of clipped) {
      const b = now.get(e.clipPanelId!);
      if (!b) {
        changes.push({ pageId, id: e.id, box: null });
        continue;
      }
      const a = then.get(e.clipPanelId!);
      if (!a || (a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)) continue;
      const sx = a.width > 0 ? b.width / a.width : 1;
      const sy = a.height > 0 ? b.height / a.height : 1;
      changes.push({
        pageId,
        id: e.id,
        box: {
          x: b.x + (e.x - a.x) * sx,
          y: b.y + (e.y - a.y) * sy,
          width: e.width * sx,
          height: e.height * sy,
        },
      });
    }
  }
  if (!changes.length) return null;
  return (draft) => {
    for (const c of changes) {
      const e = draft.pages[c.pageId]?.elements.find((x) => x.id === c.id);
      if (!e || e.type !== 'fx') continue;
      if (c.box) Object.assign(e, c.box);
      else e.clipPanelId = null;
    }
  };
};

registerFixup(fxFollowPanels);
