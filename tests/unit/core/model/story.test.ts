import { describe, expect, it } from 'vitest';
import { DocumentStore, setPageStatus, setPageTags } from '@core/commands';
import {
  chapterEvents,
  createProject,
  matchesFilter,
  normalizeTags,
  orderedPageIds,
  projectStats,
  suggestTags,
  tagIndex,
} from '@core/model';

function tagged() {
  const project = createProject({ name: 'Story', chapters: 2, pagesPerChapter: 2 });
  const store = new DocumentStore(project);
  const [p1, p2, p3, p4] = orderedPageIds(project);
  store.run(setPageTags, { pageId: p1!, group: 'characters', tags: ['Ana', 'Rook'] });
  store.run(setPageTags, { pageId: p2!, group: 'characters', tags: ['ana'] });
  store.run(setPageTags, { pageId: p3!, group: 'characters', tags: ['Rook', 'Ana'] });
  store.run(setPageTags, { pageId: p2!, group: 'events', tags: ['Heist'] });
  store.run(setPageTags, { pageId: p1!, group: 'events', tags: ['Heist', 'Arrival'] });
  store.run(setPageTags, { pageId: p4!, group: 'locations', tags: ['Docks'] });
  store.run(setPageStatus, { pageIds: [p1!, p2!], status: 'done' });
  return { store, ids: [p1!, p2!, p3!, p4!] };
}

describe('story helpers', () => {
  it('normalizes tags', () => {
    expect(normalizeTags(['  Ana ', 'ana', '', 'Old   Town', 'Rook'])).toEqual(['Ana', 'Old Town', 'Rook']);
  });

  it('setPageTags stores normalized tags', () => {
    const { store, ids } = tagged();
    store.run(setPageTags, { pageId: ids[0]!, group: 'locations', tags: [' Docks', 'docks'] });
    expect(store.project.pages[ids[0]!]?.tags.locations).toEqual(['Docks']);
  });

  it('indexes tags across the project, case-insensitively', () => {
    const { store, ids } = tagged();
    const index = tagIndex(store.project, 'characters');
    expect(index.map((u) => u.tag)).toEqual(['Ana', 'Rook']);
    expect(index[0]?.pageIds).toEqual([ids[0], ids[1], ids[2]]);
  });

  it('suggests prefix matches before substring matches', () => {
    expect(suggestTags(['Old Town', 'Docks', 'Downtown'], 'do')).toEqual(['Docks', 'Downtown']);
    expect(suggestTags(['Old Town', 'Docks', 'Downtown'], 'town')).toEqual(['Old Town', 'Downtown']);
    expect(suggestTags(['Ana', 'Rook'], '', ['ana'])).toEqual(['Rook']);
  });

  it('filters by status and tags', () => {
    const { store, ids } = tagged();
    const p = (i: number) => store.project.pages[ids[i]!]!;
    expect(matchesFilter(p(0), { statuses: ['done'], tags: ['rook'] })).toBe(true);
    expect(matchesFilter(p(1), { statuses: ['done'], tags: ['Rook'] })).toBe(false);
    expect(matchesFilter(p(3), { statuses: [], tags: ['Docks'] })).toBe(true);
    expect(matchesFilter(p(3), { statuses: ['done'], tags: [] })).toBe(false);
  });

  it('computes project stats and chapter events', () => {
    const { store } = tagged();
    const stats = projectStats(store.project);
    expect(stats.byStatus.done).toBe(2);
    expect(stats.byStatus.idea).toBe(2);
    expect(stats.progress).toBe(0.5);
    expect(stats.byChapter.map((c) => c.pages)).toEqual([2, 2]);
    expect(stats.topCharacters).toEqual([
      { tag: 'Ana', pages: 3 },
      { tag: 'Rook', pages: 2 },
    ]);
    expect(chapterEvents(store.project, store.project.chapters[0]!.id)).toEqual([
      { tag: 'Heist', pages: [1, 2] },
      { tag: 'Arrival', pages: [1] },
    ]);
  });
});
