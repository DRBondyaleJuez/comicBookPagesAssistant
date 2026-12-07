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
  flattenElements,
  refitGroups,
  type Element,
  type ElementId,
  type Page,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';
import { refit } from './text';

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
    const ids = new Set<string>(allElementIds(elements));
    for (const id of ids) {
      if (existing.has(id)) throw new CommandError('duplicate-id', `Element ${id} already exists`);
      existing.add(id);
    }
    page.elements.splice(index ?? page.elements.length, 0, ...(elements as Draft<Element>[]));
    for (const e of flattenElements(page.elements as Element[])) {
      if (ids.has(e.id) && (e.type === 'text' || e.type === 'balloon')) refit(e);
    }
    refitGroups(page.elements as Element[]);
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
    refitGroups(page.elements as Element[]);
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
    refitGroups(page.elements as Element[]);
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
      const resized =
        (c.width !== undefined && Math.abs(c.width - e.width) > 1e-6) ||
        (c.height !== undefined && Math.abs(c.height - e.height) > 1e-6);
      setElementBox(
        e,
        { x: c.x ?? e.x, y: c.y ?? e.y, width: c.width ?? e.width, height: c.height ?? e.height },
        c.rotation ?? e.rotation,
      );
      // Resizing auto-width text by hand fixes its width; the height still follows the text.
      if (resized && e.type === 'text' && e.autoFit === 'autoWidth') e.autoFit = 'growBox';
      // Resizing a balloon by hand fixes its size; its text then shrinks to fit.
      if (resized && e.type === 'balloon') e.autoSize = false;
      if (resized && (e.type === 'text' || e.type === 'balloon')) refit(e);
    }
    refitGroups(page.elements as Element[]);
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
    refitGroups(page.elements as Element[]);
    return { ids: copies.map((c) => c.id) };
  },
});

const PlaceTargetSchema = z.object({
  /** Group to move into; null for the page's top level. */
  groupId: ElementIdSchema.nullable(),
  /** Top-level layer when there is no anchor; ignored inside groups. */
  zLayer: ZLayerSchema.optional(),
  /** Place just above or below this sibling in stacking order; default: on top of the target. */
  anchor: z.object({ id: ElementIdSchema, side: z.enum(['above', 'below']) }).optional(),
});
export type PlaceTarget = z.infer<typeof PlaceTargetSchema>;

/**
 * Moves elements to another place in the stacking order: between the layers
 * above and below the panels, and into or out of groups (layers panel drag and drop).
 */
export const placeElements = defineCommand({
  type: 'element.place',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    target: PlaceTargetSchema,
  }),
  label: (p) => (p.ids.length > 1 ? `Move ${p.ids.length} layers` : 'Move layer'),
  apply: (draft, { pageId, ids, target }) => {
    const page = requirePage(draft, pageId);
    const elements = page.elements as Element[];
    const moving = new Set(ids);
    for (const id of moving) requireElement(page, id);

    // The target group must exist and must not be (inside) something being moved.
    let list: Element[] = elements;
    let zLayer = target.zLayer ?? 'above';
    if (target.groupId) {
      const found = findElement(elements, target.groupId);
      if (!found || found.element.type !== 'group') {
        throw new CommandError('not-found', `Group ${target.groupId} is not on page ${pageId}`);
      }
      const insideMoving = (id: ElementId): boolean => {
        if (moving.has(id)) return true;
        const parent = findElement(elements, id)?.group;
        return parent ? insideMoving(parent.id) : false;
      };
      if (insideMoving(target.groupId)) {
        throw new CommandError('cycle', 'A group cannot go inside itself');
      }
      list = found.element.children;
      zLayer = found.element.zLayer;
    }
    if (target.anchor) {
      if (moving.has(target.anchor.id))
        throw new CommandError('invalid', 'Cannot place next to a moving element');
      const anchor = list.find((e) => e.id === target.anchor!.id);
      if (!anchor) throw new CommandError('not-found', `Element ${target.anchor.id} is not in the target`);
      if (!target.groupId) zLayer = anchor.zLayer;
    }

    // Take the elements out, keeping their stacking order.
    const taken = flattenElements(elements).filter((e) => moving.has(e.id));
    for (const e of taken) {
      const { parent, index } = requireElement(page, e.id);
      parent.splice(index, 1);
    }
    for (const e of taken) e.zLayer = zLayer;

    let at: number;
    if (target.anchor) {
      const i = list.findIndex((e) => e.id === target.anchor!.id);
      at = target.anchor.side === 'above' ? i + 1 : i;
    } else if (target.groupId) {
      at = list.length;
    } else {
      // Top of the layer: just after its current top element.
      const last = list.findLastIndex((e) => e.zLayer === zLayer);
      at = last >= 0 ? last + 1 : zLayer === 'below' ? 0 : list.length;
    }
    list.splice(at, 0, ...taken);
    refitGroups(elements);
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
  placeElements,
];
