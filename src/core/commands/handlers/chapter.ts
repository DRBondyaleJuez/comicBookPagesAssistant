import { current } from 'immer';
import { z } from 'zod';
import {
  ChapterIdSchema,
  ColorSchema,
  clonePageWithNewIds,
  createChapter,
  createPage,
  newId,
} from '../../model';
import type { ChapterId, PageId } from '../../model';
import { CommandError, defineCommand } from '../types';
import { clampIndex, requireChapter } from './helpers';

export const addChapter = defineCommand({
  type: 'chapter.add',
  payload: z.object({
    id: ChapterIdSchema.optional(),
    title: z.string().max(200).optional(),
    index: z.number().int().nonnegative().optional(),
    /** Also create a first page in the new chapter (default true). */
    withPage: z.boolean().optional(),
  }),
  label: () => 'Add chapter',
  apply: (draft, p): { chapterId: ChapterId; pageIds: PageId[] } => {
    const n = draft.chapters.length;
    const chapter = createChapter(p.title ?? `Chapter ${n + 1}`, n, { id: p.id ?? newId('chapter') });
    if (draft.chapters.some((c) => c.id === chapter.id)) {
      throw new CommandError('duplicate-id', `Chapter ${chapter.id} already exists`);
    }
    if (p.withPage !== false) {
      const page = createPage(draft.settings);
      draft.pages[page.id] = page;
      chapter.pageIds.push(page.id);
    }
    draft.chapters.splice(clampIndex(p.index, n), 0, chapter);
    return { chapterId: chapter.id, pageIds: [...chapter.pageIds] };
  },
});

export const renameChapter = defineCommand({
  type: 'chapter.rename',
  payload: z.object({ chapterId: ChapterIdSchema, title: z.string().max(200) }),
  label: () => 'Rename chapter',
  mergeKey: (p) => `chapter.rename:${p.chapterId}`,
  apply: (draft, { chapterId, title }) => {
    requireChapter(draft, chapterId).title = title;
  },
});

export const removeChapter = defineCommand({
  type: 'chapter.remove',
  payload: z.object({
    chapterId: ChapterIdSchema,
    /** Delete the chapter's pages, or move them into the neighbouring chapter. */
    deletePages: z.boolean(),
  }),
  label: () => 'Delete chapter',
  apply: (draft, { chapterId, deletePages }) => {
    const index = draft.chapters.findIndex((c) => c.id === chapterId);
    const chapter = draft.chapters[index];
    if (!chapter) throw new CommandError('not-found', `Chapter ${chapterId} does not exist`);
    if (draft.chapters.length === 1) {
      throw new CommandError('last-chapter', 'A project needs at least one chapter');
    }
    const remainingPages = draft.chapters.reduce(
      (n, c) => n + (c.id === chapterId ? 0 : c.pageIds.length),
      0,
    );
    if (deletePages && remainingPages === 0 && chapter.pageIds.length > 0) {
      throw new CommandError(
        'last-page',
        'A project needs at least one page',
        'Move the pages to another chapter instead of deleting them.',
      );
    }
    if (deletePages) {
      for (const id of chapter.pageIds) delete draft.pages[id];
    } else {
      // Append to the previous chapter, or prepend to the next one if this is the first.
      const target = index > 0 ? draft.chapters[index - 1] : draft.chapters[index + 1];
      if (index > 0) target?.pageIds.push(...chapter.pageIds);
      else target?.pageIds.unshift(...chapter.pageIds);
    }
    draft.chapters.splice(index, 1);
  },
});

export const reorderChapter = defineCommand({
  type: 'chapter.reorder',
  payload: z.object({ chapterId: ChapterIdSchema, toIndex: z.number().int().nonnegative() }),
  label: () => 'Move chapter',
  apply: (draft, { chapterId, toIndex }) => {
    const from = draft.chapters.findIndex((c) => c.id === chapterId);
    if (from < 0) throw new CommandError('not-found', `Chapter ${chapterId} does not exist`);
    const [chapter] = draft.chapters.splice(from, 1);
    if (chapter) draft.chapters.splice(clampIndex(toIndex, draft.chapters.length), 0, chapter);
  },
});

export const setChapterColor = defineCommand({
  type: 'chapter.setColor',
  payload: z.object({ chapterId: ChapterIdSchema, color: ColorSchema }),
  label: () => 'Change chapter color',
  mergeKey: (p) => `chapter.setColor:${p.chapterId}`,
  apply: (draft, { chapterId, color }) => {
    requireChapter(draft, chapterId).color = color;
  },
});

export const setChapterCollapsed = defineCommand({
  type: 'chapter.setCollapsed',
  payload: z.object({ chapterId: ChapterIdSchema, collapsed: z.boolean() }),
  label: (p) => (p.collapsed ? 'Collapse chapter' : 'Expand chapter'),
  apply: (draft, { chapterId, collapsed }) => {
    requireChapter(draft, chapterId).collapsed = collapsed;
  },
});

export const setChapterSynopsis = defineCommand({
  type: 'chapter.setSynopsis',
  payload: z.object({ chapterId: ChapterIdSchema, synopsis: z.string() }),
  label: () => 'Edit chapter synopsis',
  mergeKey: (p) => `chapter.setSynopsis:${p.chapterId}`,
  apply: (draft, { chapterId, synopsis }) => {
    requireChapter(draft, chapterId).synopsis = synopsis;
  },
});

export const duplicateChapter = defineCommand({
  type: 'chapter.duplicate',
  payload: z.object({ chapterId: ChapterIdSchema }),
  label: () => 'Duplicate chapter',
  apply: (draft, { chapterId }): { chapterId: ChapterId; pageIds: PageId[] } => {
    const index = draft.chapters.findIndex((c) => c.id === chapterId);
    const source = draft.chapters[index];
    if (!source) throw new CommandError('not-found', `Chapter ${chapterId} does not exist`);
    const copy = createChapter(`${source.title} (copy)`, draft.chapters.length, {
      color: source.color,
      synopsis: source.synopsis,
    });
    for (const pageId of source.pageIds) {
      const page = draft.pages[pageId];
      if (!page) continue;
      const clone = clonePageWithNewIds(current(page));
      draft.pages[clone.id] = clone;
      copy.pageIds.push(clone.id);
    }
    draft.chapters.splice(index + 1, 0, copy);
    return { chapterId: copy.id, pageIds: [...copy.pageIds] };
  },
});

export const chapterCommands = [
  duplicateChapter,
  addChapter,
  renameChapter,
  removeChapter,
  reorderChapter,
  setChapterColor,
  setChapterCollapsed,
  setChapterSynopsis,
];
