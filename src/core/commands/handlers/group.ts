import { z } from 'zod';
import type { Draft } from 'immer';
import {
  alignDeltas,
  distributeDeltas,
  elementBounds,
  normalizeDegrees,
  rotatePoint,
  translateElement,
  unionRects,
} from '../../geometry';
import {
  ElementIdSchema,
  PageIdSchema,
  createGroupElement,
  findElement,
  liveArea,
  pageRect,
  refitGroups,
  type Element,
  type ElementId,
  type GroupElement,
  type Page,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

function locate(page: Draft<Page>, id: ElementId) {
  const found = findElement(page.elements as Element[], id);
  if (!found) throw new CommandError('not-found', `Element ${id} is not on page ${page.id}`);
  return found;
}

export const createGroup = defineCommand({
  type: 'group.create',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    /** Optional id for the new group (agents may want to name it up front). */
    groupId: ElementIdSchema.optional(),
    name: z.string().max(200).optional(),
  }),
  label: () => 'Group',
  apply: (draft, { pageId, ids, groupId, name }): { id: ElementId } => {
    const page = requirePage(draft, pageId);
    const unique = [...new Set(ids)];
    const found = unique.map((id) => locate(page, id));
    const parent = found[0]!.parent;
    if (found.some((f) => f.parent !== parent)) {
      throw new CommandError(
        'mixed-parents',
        'These elements are in different groups',
        'Select elements in one group.',
      );
    }
    if (groupId && findElement(page.elements as Element[], groupId)) {
      throw new CommandError('duplicate-id', `Element ${groupId} already exists`);
    }
    const indices = found.map((f) => f.index).sort((a, b) => a - b);
    const top = parent[indices.at(-1)!]!;
    const children = indices.map((i) => parent[i]!);
    for (const c of children) c.zLayer = top.zLayer;
    for (const i of [...indices].reverse()) parent.splice(i, 1);
    const group = createGroupElement(children, { zLayer: top.zLayer, ...(groupId ? { id: groupId } : {}) });
    if (name !== undefined) group.name = name;
    parent.splice(indices.at(-1)! - (indices.length - 1), 0, group);
    refitGroups(page.elements as Element[]);
    return { id: group.id };
  },
});

/**
 * Puts a group's children back in its place. The group's rotation, opacity,
 * visibility and lock carry over to the children so nothing moves on the page.
 */
export const dissolveGroup = defineCommand({
  type: 'group.dissolve',
  payload: z.object({ pageId: PageIdSchema, ids: z.array(ElementIdSchema).min(1) }),
  label: (p) => (p.ids.length > 1 ? `Ungroup ${p.ids.length} groups` : 'Ungroup'),
  apply: (draft, { pageId, ids }): { ids: ElementId[] } => {
    const page = requirePage(draft, pageId);
    const released: ElementId[] = [];
    for (const id of new Set(ids)) {
      const { element, parent, index } = locate(page, id);
      if (element.type !== 'group') throw new CommandError('not-a-group', `Element ${id} is not a group`);
      const g = element as GroupElement;
      const center = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
      for (const child of g.children) {
        if (g.rotation) {
          const c = { x: child.x + child.width / 2, y: child.y + child.height / 2 };
          const moved = rotatePoint(c, center, g.rotation);
          translateElement(child, moved.x - c.x, moved.y - c.y);
          child.rotation = normalizeDegrees(child.rotation + g.rotation);
        }
        child.opacity *= g.opacity;
        child.visible &&= g.visible;
        child.locked ||= g.locked;
        child.zLayer = g.zLayer;
        released.push(child.id);
      }
      parent.splice(index, 1, ...g.children);
    }
    refitGroups(page.elements as Element[]);
    return { ids: released };
  },
});

const RelativeToSchema = z.enum(['selection', 'page', 'live', 'key']);
export type AlignRelativeTo = z.infer<typeof RelativeToSchema>;

export const alignElements = defineCommand({
  type: 'element.align',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    edge: z.enum(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom']),
    /** Align to the selection's bounds, the trim, the live area or one key element. */
    to: RelativeToSchema.default('selection'),
    keyId: ElementIdSchema.optional(),
  }),
  label: () => 'Align',
  apply: (draft, { pageId, ids, edge, to, keyId }) => {
    const page = requirePage(draft, pageId);
    const elements = [...new Set(ids)].map((id) => locate(page, id).element);
    const boxes = elements.map(elementBounds);
    let target;
    if (to === 'page') target = pageRect(draft.settings);
    else if (to === 'live') target = liveArea(draft.settings);
    else if (to === 'key') {
      if (!keyId) throw new CommandError('invalid', 'Choose a key object to align to');
      target = elementBounds(locate(page, keyId).element);
    } else target = unionRects(boxes)!;
    alignDeltas(boxes, edge, target).forEach((d, i) => {
      if (d.x || d.y) translateElement(elements[i]!, d.x, d.y);
    });
    refitGroups(page.elements as Element[]);
  },
});

export const distributeElements = defineCommand({
  type: 'element.distribute',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(2),
    axis: z.enum(['horizontal', 'vertical']),
    mode: z.enum(['centers', 'spacing']).default('spacing'),
    /** Spread between the outermost elements, or across the trim or live area. */
    to: z.enum(['selection', 'page', 'live']).default('selection'),
  }),
  label: () => 'Distribute',
  apply: (draft, { pageId, ids, axis, mode, to }) => {
    const page = requirePage(draft, pageId);
    const elements = [...new Set(ids)].map((id) => locate(page, id).element);
    if (to === 'selection' && elements.length < 3) {
      throw new CommandError('too-few', 'Select at least three elements to distribute');
    }
    const area =
      to === 'page' ? pageRect(draft.settings) : to === 'live' ? liveArea(draft.settings) : undefined;
    distributeDeltas(elements.map(elementBounds), axis, mode, area).forEach((d, i) => {
      if (d.x || d.y) translateElement(elements[i]!, d.x, d.y);
    });
    refitGroups(page.elements as Element[]);
  },
});

export const groupCommands = [createGroup, dissolveGroup, alignElements, distributeElements];
