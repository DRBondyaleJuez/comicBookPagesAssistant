import { z } from 'zod';
import type { Draft } from 'immer';
import { PageIdSchema, type Guides, type PageId, type Project } from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

const target = {
  /** "project" guides show on every page; "page" guides only on `pageId`. */
  scope: z.enum(['page', 'project']),
  pageId: PageIdSchema.optional(),
  axis: z.enum(['vertical', 'horizontal']),
};

function guidesOf(
  draft: Draft<Project>,
  scope: 'page' | 'project',
  pageId: PageId | undefined,
): Draft<Guides> {
  if (scope === 'project') return draft.guides;
  if (!pageId) throw new CommandError('invalid', 'Page guides need a pageId');
  return requirePage(draft, pageId).guides;
}

function requireIndex(list: number[], index: number) {
  if (index < 0 || index >= list.length) throw new CommandError('not-found', `No guide at index ${index}`);
}

export const addGuide = defineCommand({
  type: 'guide.add',
  payload: z.object({ ...target, position: z.number().finite() }),
  label: () => 'Add guide',
  apply: (draft, { scope, pageId, axis, position }): { index: number } => {
    const list = guidesOf(draft, scope, pageId)[axis];
    list.push(position);
    return { index: list.length - 1 };
  },
});

export const moveGuide = defineCommand({
  type: 'guide.move',
  payload: z.object({ ...target, index: z.number().int().nonnegative(), position: z.number().finite() }),
  label: () => 'Move guide',
  apply: (draft, { scope, pageId, axis, index, position }) => {
    const list = guidesOf(draft, scope, pageId)[axis];
    requireIndex(list, index);
    list[index] = position;
  },
});

export const removeGuide = defineCommand({
  type: 'guide.remove',
  payload: z.object({ ...target, index: z.number().int().nonnegative() }),
  label: () => 'Remove guide',
  apply: (draft, { scope, pageId, axis, index }) => {
    const list = guidesOf(draft, scope, pageId)[axis];
    requireIndex(list, index);
    list.splice(index, 1);
  },
});

export const clearGuides = defineCommand({
  type: 'guide.clear',
  payload: z.object({ scope: target.scope, pageId: PageIdSchema.optional() }),
  label: () => 'Clear guides',
  apply: (draft, { scope, pageId }) => {
    const guides = guidesOf(draft, scope, pageId);
    guides.vertical = [];
    guides.horizontal = [];
  },
});

export const guideCommands = [addGuide, moveGuide, removeGuide, clearGuides];
