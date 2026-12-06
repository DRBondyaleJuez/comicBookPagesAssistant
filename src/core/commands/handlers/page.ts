import { current } from 'immer';
import { z } from 'zod';
import {
  ChapterIdSchema,
  PageIdSchema,
  PageStatusSchema,
  clonePageWithNewIds,
  createPage,
  newId,
  normalizeTags,
} from '../../model';
import type { PageId } from '../../model';
import { CommandError, defineCommand } from '../types';
import { chapterOfPage, clampIndex, requireChapter, requirePage, totalPages } from './helpers';

export const addPage = defineCommand({
  type: 'page.add',
  payload: z.object({
    chapterId: ChapterIdSchema,
    /** Position within the chapter; defaults to the end. */
    index: z.number().int().nonnegative().optional(),
    count: z.number().int().min(1).max(500).optional(),
    /** Ids to use for the new pages (for deterministic callers such as agents). */
    ids: z.array(PageIdSchema).optional(),
  }),
  label: (p) => ((p.count ?? 1) > 1 ? `Add ${p.count} pages` : 'Add page'),
  apply: (draft, p): { pageIds: PageId[] } => {
    const chapter = requireChapter(draft, p.chapterId);
    const count = p.ids?.length ?? p.count ?? 1;
    const pageIds: PageId[] = [];
    for (let i = 0; i < count; i++) {
      const id = p.ids?.[i] ?? newId('page');
      if (draft.pages[id]) throw new CommandError('duplicate-id', `Page ${id} already exists`);
      draft.pages[id] = createPage(draft.settings, { id });
      pageIds.push(id);
    }
    chapter.pageIds.splice(clampIndex(p.index, chapter.pageIds.length), 0, ...pageIds);
    return { pageIds };
  },
});

export const duplicatePages = defineCommand({
  type: 'page.duplicate',
  payload: z.object({ pageIds: z.array(PageIdSchema).min(1) }),
  label: (p) => (p.pageIds.length > 1 ? `Duplicate ${p.pageIds.length} pages` : 'Duplicate page'),
  apply: (draft, { pageIds }): { pageIds: PageId[] } => {
    const created: PageId[] = [];
    for (const id of pageIds) {
      const original = requirePage(draft, id);
      const chapter = chapterOfPage(draft, id);
      const copy = clonePageWithNewIds(current(original));
      if (copy.title) copy.title = `${copy.title} (copy)`;
      draft.pages[copy.id] = copy;
      // Insert after the original, or after the copy made for a preceding duplicate.
      let at = chapter.pageIds.indexOf(id) + 1;
      while (at < chapter.pageIds.length && created.includes(chapter.pageIds[at] as PageId)) at++;
      chapter.pageIds.splice(at, 0, copy.id);
      created.push(copy.id);
    }
    return { pageIds: created };
  },
});

export const removePages = defineCommand({
  type: 'page.remove',
  payload: z.object({ pageIds: z.array(PageIdSchema).min(1) }),
  label: (p) => (p.pageIds.length > 1 ? `Delete ${p.pageIds.length} pages` : 'Delete page'),
  apply: (draft, { pageIds }) => {
    const unique = [...new Set(pageIds)];
    for (const id of unique) requirePage(draft, id);
    if (unique.length >= totalPages(draft)) {
      throw new CommandError('last-page', 'A project needs at least one page');
    }
    const remove = new Set<string>(unique);
    for (const chapter of draft.chapters) chapter.pageIds = chapter.pageIds.filter((id) => !remove.has(id));
    for (const id of unique) delete draft.pages[id];
  },
});

export const movePages = defineCommand({
  type: 'page.move',
  payload: z.object({
    /** Pages to move, in the order they should end up. */
    pageIds: z.array(PageIdSchema).min(1),
    chapterId: ChapterIdSchema,
    /** Insertion index in the target chapter, counted before the moved pages are taken out. */
    index: z.number().int().nonnegative(),
  }),
  label: (p) => (p.pageIds.length > 1 ? `Move ${p.pageIds.length} pages` : 'Move page'),
  apply: (draft, { pageIds, chapterId, index }) => {
    const unique = [...new Set(pageIds)];
    for (const id of unique) chapterOfPage(draft, id);
    const target = requireChapter(draft, chapterId);
    const moving = new Set<string>(unique);
    const before = target.pageIds.slice(0, index).filter((id) => moving.has(id)).length;
    for (const chapter of draft.chapters) chapter.pageIds = chapter.pageIds.filter((id) => !moving.has(id));
    target.pageIds.splice(clampIndex(index - before, target.pageIds.length), 0, ...unique);
  },
});

export const setPageTitle = defineCommand({
  type: 'page.setTitle',
  payload: z.object({ pageId: PageIdSchema, title: z.string().max(200) }),
  label: () => 'Rename page',
  mergeKey: (p) => `page.setTitle:${p.pageId}`,
  apply: (draft, { pageId, title }) => {
    requirePage(draft, pageId).title = title;
  },
});

export const setPageNotes = defineCommand({
  type: 'page.setNotes',
  payload: z.object({ pageId: PageIdSchema, notes: z.string() }),
  label: () => 'Edit page notes',
  mergeKey: (p) => `page.setNotes:${p.pageId}`,
  apply: (draft, { pageId, notes }) => {
    requirePage(draft, pageId).notes = notes;
  },
});

export const setPageStatus = defineCommand({
  type: 'page.setStatus',
  payload: z.object({ pageIds: z.array(PageIdSchema).min(1), status: PageStatusSchema }),
  label: () => 'Change page status',
  apply: (draft, { pageIds, status }) => {
    for (const id of pageIds) requirePage(draft, id).status = status;
  },
});

export const setPageTags = defineCommand({
  type: 'page.setTags',
  payload: z.object({
    pageId: PageIdSchema,
    group: z.enum(['characters', 'locations', 'events']),
    tags: z.array(z.string()),
  }),
  label: () => 'Edit tags',
  apply: (draft, { pageId, group, tags }) => {
    requirePage(draft, pageId).tags[group] = normalizeTags(tags);
  },
});

export const pageCommands = [
  addPage,
  duplicatePages,
  removePages,
  movePages,
  setPageTitle,
  setPageNotes,
  setPageStatus,
  setPageTags,
];
