import { z } from 'zod';
import type { Draft } from 'immer';
import { setElementBox, translateElement } from '../../geometry';
import {
  ElementIdSchema,
  ElementSchema,
  PageIdSchema,
  ZLayerSchema,
  allElementIds,
  cloneElementsWithNewIds,
  findElement,
  type Element,
  type ElementId,
  type Page,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

function requireElement(page: Draft<Page>, id: ElementId) {
  const found = findElement(page.elements as Element[], id);
  if (!found) throw new CommandError('not-found', `Element ${id} is not on page ${page.id}`);
  return found as { element: Draft<Element>; parent: Draft<Element>[]; index: number };
}

/** All ids must live in the same list (top level or one group). */
function siblings(page: Draft<Page>, ids: readonly ElementId[]): Draft<Element>[] {
  const parents = new Set(ids.map((id) => requireElement(page, id).parent));
  if (parents.size !== 1) {
    throw new CommandError(
      'mixed-parents',
      'These elements are in different groups',
      'Select elements in one group.',
    );
  }
  return [...parents][0]!;
}

const mergeField = {
  /** Commands with the same merge key in quick succession become one undo step (nudging). */
  merge: z.string().optional(),
};

export const addElements = defineCommand({
  type: 'element.add',
  payload: z.object({
    pageId: PageIdSchema,
    elements: z.array(ElementSchema).min(1),
    /** Insertion index in the page's element list; default: on top. */
    index: z.number().int().nonnegative().optional(),
  }),
  label: (p) => (p.elements.length > 1 ? `Add ${p.elements.length} elements` : 'Add element'),
  apply: (draft, { pageId, elements, index }): { ids: ElementId[] } => {
    const page = requirePage(draft, pageId);
    const existing = new Set(allElementIds(page.elements as Element[]));
    for (const id of allElementIds(elements)) {
      if (existing.has(id)) throw new CommandError('duplicate-id', `Element ${id} already exists`);
      existing.add(id);
    }
    page.elements.splice(index ?? page.elements.length, 0, ...(elements as Draft<Element>[]));
    return { ids: elements.map((e) => e.id) };
  },
});

export const removeElements = defineCommand({
  type: 'element.remove',
  payload: z.object({ pageId: PageIdSchema, ids: z.array(ElementIdSchema).min(1) }),
  label: (p) => (p.ids.length > 1 ? `Delete ${p.ids.length} elements` : 'Delete element'),
  apply: (draft, { pageId, ids }) => {
    const page = requirePage(draft, pageId);
    for (const id of new Set(ids)) {
      const { parent, index } = requireElement(page, id);
      parent.splice(index, 1);
    }
  },
});

export const moveElements = defineCommand({
  type: 'element.move',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    dx: z.number().finite(),
    dy: z.number().finite(),
    ...mergeField,
  }),
  label: (p) => (p.ids.length > 1 ? `Move ${p.ids.length} elements` : 'Move element'),
  mergeKey: (p) => (p.merge ? `element.move:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, dx, dy }) => {
    const page = requirePage(draft, pageId);
    for (const id of new Set(ids)) translateElement(requireElement(page, id).element as Element, dx, dy);
  },
});

const ChangeSchema = z.object({
  id: ElementIdSchema,
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  width: z.number().finite().nonnegative().optional(),
  height: z.number().finite().nonnegative().optional(),
  rotation: z.number().finite().optional(),
});

export const transformElements = defineCommand({
  type: 'element.transform',
  payload: z.object({ pageId: PageIdSchema, changes: z.array(ChangeSchema).min(1), ...mergeField }),
  label: (p) => (p.changes.length > 1 ? `Transform ${p.changes.length} elements` : 'Transform element'),
  mergeKey: (p) => (p.merge ? `element.transform:${p.merge}` : undefined),
  apply: (draft, { pageId, changes }) => {
    const page = requirePage(draft, pageId);
    for (const c of changes) {
      const e = requireElement(page, c.id).element as Element;
      setElementBox(
        e,
        { x: c.x ?? e.x, y: c.y ?? e.y, width: c.width ?? e.width, height: c.height ?? e.height },
        c.rotation ?? e.rotation,
      );
    }
  },
});

export const updateElement = defineCommand({
  type: 'element.update',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    patch: z.object({
      name: z.string().max(200).optional(),
      opacity: z.number().min(0).max(1).optional(),
      visible: z.boolean().optional(),
      locked: z.boolean().optional(),
    }),
    ...mergeField,
  }),
  label: ({ patch }) =>
    patch.name !== undefined
      ? 'Rename element'
      : patch.visible !== undefined
        ? patch.visible
          ? 'Show element'
          : 'Hide element'
        : patch.locked !== undefined
          ? patch.locked
            ? 'Lock element'
            : 'Unlock element'
          : 'Change opacity',
  mergeKey: (p) => (p.merge ? `element.update:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, patch }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) Object.assign(requireElement(page, id).element, patch);
  },
});

export const ZOrderSchema = z.enum(['forward', 'backward', 'front', 'back']);

/** Reorders within each element's own layer (below/above panels) and parent list. */
export const reorderElements = defineCommand({
  type: 'element.reorder',
  payload: z.object({ pageId: PageIdSchema, ids: z.array(ElementIdSchema).min(1), to: ZOrderSchema }),
  label: ({ to }) =>
    ({ forward: 'Bring forward', backward: 'Send backward', front: 'Bring to front', back: 'Send to back' })[
      to
    ],
  apply: (draft, { pageId, ids, to }) => {
    const page = requirePage(draft, pageId);
    const list = siblings(page, ids);
    const moving = new Set<string>(ids);
    for (const layer of ['below', 'above'] as const) {
      const slots = list.flatMap((e, i) => (e.zLayer === layer ? [i] : []));
      const seq = slots.map((i) => list[i]!);
      if (!seq.some((e) => moving.has(e.id))) continue;
      let next: Draft<Element>[];
      if (to === 'front' || to === 'back') {
        const sel = seq.filter((e) => moving.has(e.id));
        const rest = seq.filter((e) => !moving.has(e.id));
        next = to === 'front' ? [...rest, ...sel] : [...sel, ...rest];
      } else {
        next = [...seq];
        const step = to === 'forward' ? 1 : -1;
        const order = to === 'forward' ? [...next.keys()].reverse() : [...next.keys()];
        for (const i of order) {
          const j = i + step;
          if (moving.has(next[i]!.id) && j >= 0 && j < next.length && !moving.has(next[j]!.id)) {
            [next[i], next[j]] = [next[j]!, next[i]!];
          }
        }
      }
      slots.forEach((slot, k) => (list[slot] = next[k]!));
    }
  },
});

export const setElementLayer = defineCommand({
  type: 'element.setLayer',
  payload: z.object({ pageId: PageIdSchema, ids: z.array(ElementIdSchema).min(1), zLayer: ZLayerSchema }),
  label: ({ zLayer }) => (zLayer === 'above' ? 'Move above panels' : 'Move below panels'),
  apply: (draft, { pageId, ids, zLayer }) => {
    const page = requirePage(draft, pageId);
    const list = page.elements;
    const moving = ids
      .map((id) => list.find((e) => e.id === id))
      .filter((e): e is Draft<Element> => !!e && e.zLayer !== zLayer);
    if (ids.some((id) => !list.some((e) => e.id === id))) {
      throw new CommandError('not-top-level', 'Only top-level elements can change layer', 'Ungroup first.');
    }
    if (!moving.length) return;
    const set = new Set(moving.map((e) => e.id));
    const rest = list.filter((e) => !set.has(e.id));
    for (const e of moving) e.zLayer = zLayer;
    // Land just above the panels: bottom of "above", or top of "below".
    const at =
      zLayer === 'above'
        ? (() => {
            const i = rest.findIndex((e) => e.zLayer === 'above');
            return i < 0 ? rest.length : i;
          })()
        : rest.reduce((last, e, i) => (e.zLayer === 'below' ? i + 1 : last), 0);
    rest.splice(at, 0, ...moving);
    page.elements = rest;
  },
});

export const duplicateElements = defineCommand({
  type: 'element.duplicate',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    offset: z.object({ x: z.number().finite(), y: z.number().finite() }).default({ x: 5, y: 5 }),
  }),
  label: (p) => (p.ids.length > 1 ? `Duplicate ${p.ids.length} elements` : 'Duplicate element'),
  apply: (draft, { pageId, ids, offset }): { ids: ElementId[] } => {
    const page = requirePage(draft, pageId);
    const list = siblings(page, ids);
    const ordered = list.filter((e) => ids.includes(e.id));
    const copies = cloneElementsWithNewIds(ordered.map((e) => JSON.parse(JSON.stringify(e)) as Element));
    for (const c of copies) translateElement(c, offset.x, offset.y);
    const last = Math.max(...ordered.map((e) => list.indexOf(e)));
    list.splice(last + 1, 0, ...(copies as Draft<Element>[]));
    return { ids: copies.map((c) => c.id) };
  },
});

export const elementCommands = [
  addElements,
  removeElements,
  moveElements,
  transformElements,
  updateElement,
  reorderElements,
  setElementLayer,
  duplicateElements,
];
