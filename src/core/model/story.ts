import type { ChapterId, PageId } from './ids';
import { PageStatusSchema, type Page, type PageStatus, type PageTags, type Project } from './schema';
import { orderedPageIds } from './selectors';

export const PAGE_STATUSES: readonly PageStatus[] = PageStatusSchema.options;
export const STATUS_LABELS: Record<PageStatus, string> = {
  idea: 'Idea',
  draft: 'Draft',
  inked: 'Inked',
  lettered: 'Lettered',
  done: 'Done',
};

export type TagGroup = keyof PageTags;
export const TAG_GROUPS: readonly TagGroup[] = ['characters', 'locations', 'events'];
export const TAG_GROUP_LABELS: Record<TagGroup, string> = {
  characters: 'Characters',
  locations: 'Locations',
  events: 'Events',
};
export const MAX_TAG_LENGTH = 60;

const key = (tag: string) => tag.toLocaleLowerCase();

/** Trims, collapses whitespace, drops empties and case-insensitive duplicates (first spelling wins). */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH);
    if (!tag || seen.has(key(tag))) continue;
    seen.add(key(tag));
    out.push(tag);
  }
  return out;
}

export interface TagUse {
  tag: string;
  /** Pages using the tag, in reading order. */
  pageIds: PageId[];
}

/** Every tag of a group with the pages that use it; most used first, then alphabetical. */
export function tagIndex(project: Project, group: TagGroup): TagUse[] {
  const uses = new Map<string, TagUse>();
  for (const id of orderedPageIds(project)) {
    const page = project.pages[id];
    if (!page) continue;
    for (const tag of page.tags[group]) {
      const k = key(tag);
      const use = uses.get(k) ?? { tag, pageIds: [] };
      use.pageIds.push(id);
      uses.set(k, use);
    }
  }
  return [...uses.values()].sort((a, b) => b.pageIds.length - a.pageIds.length || a.tag.localeCompare(b.tag));
}

/** Autocomplete: tags starting with the query first, then tags containing it. */
export function suggestTags(
  known: readonly string[],
  query: string,
  exclude: readonly string[] = [],
  limit = 8,
): string[] {
  const q = key(query.trim());
  const skip = new Set(exclude.map(key));
  const candidates = known.filter((t) => !skip.has(key(t)));
  if (!q) return candidates.slice(0, limit);
  const starts = candidates.filter((t) => key(t).startsWith(q));
  const contains = candidates.filter((t) => !key(t).startsWith(q) && key(t).includes(q));
  return [...starts, ...contains].slice(0, limit);
}

export interface PageFilter {
  /** Pages with any of these statuses (all when empty). */
  statuses: readonly PageStatus[];
  /** Pages carrying every one of these tags, in any group. */
  tags: readonly string[];
}

export function matchesFilter(page: Page, filter: PageFilter): boolean {
  if (filter.statuses.length && !filter.statuses.includes(page.status)) return false;
  if (!filter.tags.length) return true;
  const all = new Set(TAG_GROUPS.flatMap((g) => page.tags[g].map(key)));
  return filter.tags.every((t) => all.has(key(t)));
}

export interface ProjectStats {
  pages: number;
  byStatus: Record<PageStatus, number>;
  byChapter: { chapterId: ChapterId; title: string; color: string; pages: number }[];
  topCharacters: { tag: string; pages: number }[];
  /** Share of pages marked done, 0..1. */
  progress: number;
}

export function projectStats(project: Project, topN = 5): ProjectStats {
  const byStatus = Object.fromEntries(PAGE_STATUSES.map((s) => [s, 0])) as Record<PageStatus, number>;
  const ids = orderedPageIds(project);
  for (const id of ids) {
    const page = project.pages[id];
    if (page) byStatus[page.status]++;
  }
  return {
    pages: ids.length,
    byStatus,
    byChapter: project.chapters.map((c) => ({
      chapterId: c.id,
      title: c.title,
      color: c.color,
      pages: c.pageIds.length,
    })),
    topCharacters: tagIndex(project, 'characters')
      .slice(0, topN)
      .map((u) => ({ tag: u.tag, pages: u.pageIds.length })),
    progress: ids.length ? byStatus.done / ids.length : 0,
  };
}

export interface ChapterEvent {
  tag: string;
  /** 1-based page numbers across the project. */
  pages: number[];
}

/** Events tagged on a chapter's pages, in order of first appearance. */
export function chapterEvents(project: Project, chapterId: ChapterId): ChapterEvent[] {
  const chapter = project.chapters.find((c) => c.id === chapterId);
  if (!chapter) return [];
  const numbers = new Map(orderedPageIds(project).map((id, i) => [id, i + 1]));
  const events = new Map<string, ChapterEvent>();
  for (const id of chapter.pageIds) {
    for (const tag of project.pages[id]?.tags.events ?? []) {
      const event = events.get(key(tag)) ?? { tag, pages: [] };
      event.pages.push(numbers.get(id) ?? 0);
      events.set(key(tag), event);
    }
  }
  return [...events.values()];
}
