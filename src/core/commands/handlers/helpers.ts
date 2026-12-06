import type { Draft } from 'immer';
import type { Chapter, ChapterId, Page, PageId, Project } from '../../model';
import { CommandError } from '../types';

export function requireChapter(draft: Draft<Project>, id: ChapterId): Draft<Chapter> {
  const chapter = draft.chapters.find((c) => c.id === id);
  if (!chapter) throw new CommandError('not-found', `Chapter ${id} does not exist`);
  return chapter;
}

export function requirePage(draft: Draft<Project>, id: PageId): Draft<Page> {
  const page = draft.pages[id];
  if (!page) throw new CommandError('not-found', `Page ${id} does not exist`);
  return page;
}

export function chapterOfPage(draft: Draft<Project>, id: PageId): Draft<Chapter> {
  const chapter = draft.chapters.find((c) => c.pageIds.includes(id));
  if (!chapter) throw new CommandError('not-found', `Page ${id} is not in any chapter`);
  return chapter;
}

export function clampIndex(index: number | undefined, length: number): number {
  if (index === undefined) return length;
  return Math.max(0, Math.min(length, Math.trunc(index)));
}

export function totalPages(draft: Draft<Project>): number {
  return draft.chapters.reduce((n, c) => n + c.pageIds.length, 0);
}
