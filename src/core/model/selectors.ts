import type { ChapterId, PageId } from './ids';
import type { Rect } from './primitives';
import type { Chapter, Page, Project, ProjectSettings } from './schema';

/** The trim rectangle: (0,0) is the top-left trim corner. */
export function pageRect(s: ProjectSettings): Rect {
  return { x: 0, y: 0, width: s.width, height: s.height };
}

export function bleedRect(s: ProjectSettings): Rect {
  return { x: -s.bleed, y: -s.bleed, width: s.width + 2 * s.bleed, height: s.height + 2 * s.bleed };
}

/** The area inside the permanent padding, where panels live. */
export function liveArea(s: ProjectSettings): Rect {
  const { top, bottom, left, right } = s.padding;
  return {
    x: left,
    y: top,
    width: Math.max(0, s.width - left - right),
    height: Math.max(0, s.height - top - bottom),
  };
}

export function getPage(project: Project, id: PageId): Page | undefined {
  return project.pages[id];
}

export function getChapter(project: Project, id: ChapterId): Chapter | undefined {
  return project.chapters.find((c) => c.id === id);
}

export function getChapterOfPage(project: Project, pageId: PageId): Chapter | undefined {
  return project.chapters.find((c) => c.pageIds.includes(pageId));
}

/** All page ids in reading order. */
export function orderedPageIds(project: Project): PageId[] {
  return project.chapters.flatMap((c) => c.pageIds);
}

/** 1-based page number across the whole project, or 0 if not found. */
export function pageNumber(project: Project, pageId: PageId): number {
  return orderedPageIds(project).indexOf(pageId) + 1;
}

export function pageCount(project: Project): number {
  return project.chapters.reduce((n, c) => n + c.pageIds.length, 0);
}
