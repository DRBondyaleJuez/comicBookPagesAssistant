import { describe, expect, it } from 'vitest';
import { DocumentStore, movePages, setChapterCollapsed } from '@core/commands';
import { createProject, orderedPageIds } from '@core/model';
import {
  buildRows,
  chapterDropIndex,
  inReadingOrder,
  isNoopMove,
  nudgeTarget,
  selectRange,
  visibleRange,
} from '../../../src/ui/lib/sorter';

const opts = { columns: 1, headerHeight: 30, pageRowHeight: 60 };

describe('buildRows', () => {
  it('lays out chapter headers and page rows with offsets', () => {
    const project = createProject({ name: 'Rows', chapters: 2, pagesPerChapter: 3 });
    const layout = buildRows(project, opts);
    expect(layout.rows.map((r) => r.kind)).toEqual([
      'chapter',
      'pages',
      'pages',
      'pages',
      'chapter',
      'pages',
      'pages',
      'pages',
    ]);
    expect(layout.offsets[4]).toBe(30 + 3 * 60);
    expect(layout.total).toBe(2 * 30 + 6 * 60);
  });

  it('groups pages in grid view and hides collapsed chapters', () => {
    const project = createProject({ name: 'Grid', chapters: 2, pagesPerChapter: 3 });
    const store = new DocumentStore(project);
    store.run(setChapterCollapsed, { chapterId: project.chapters[1]!.id, collapsed: true });
    const layout = buildRows(store.project, { ...opts, columns: 2 });
    expect(layout.rows).toHaveLength(4);
    const second = layout.rows[2];
    expect(second?.kind === 'pages' && second.pageIds).toHaveLength(1);
    expect(second?.kind === 'pages' && second.startIndex).toBe(2);
  });
});

describe('visibleRange', () => {
  it('returns only rows near the viewport', () => {
    const project = createProject({ name: 'Big', chapters: 1, pagesPerChapter: 500 });
    const layout = buildRows(project, opts);
    const [start, end] = visibleRange(layout, 6000, 600, 2);
    expect(end - start).toBeLessThan(20);
    expect(layout.offsets[start]!).toBeLessThanOrEqual(6000);
    expect(layout.offsets[end - 1]!).toBeGreaterThanOrEqual(6000 + 600 - 60);
    expect(visibleRange(layout, 0, 600, 0)[0]).toBe(0);
  });
});

describe('selection helpers', () => {
  it('selects ranges in either direction and sorts by reading order', () => {
    const project = createProject({ name: 'Sel', chapters: 2, pagesPerChapter: 2 });
    const ids = orderedPageIds(project);
    expect(selectRange(ids, ids[3]!, ids[1]!)).toEqual(ids.slice(1, 4));
    expect(inReadingOrder(project, [ids[2]!, ids[0]!])).toEqual([ids[0], ids[2]]);
  });
});

describe('nudgeTarget', () => {
  it('moves within a chapter and across chapter boundaries', () => {
    const project = createProject({ name: 'Nudge', chapters: 2, pagesPerChapter: 2 });
    const store = new DocumentStore(project);
    const [a, b, c] = orderedPageIds(project);
    const [c1, c2] = project.chapters;

    const down = nudgeTarget(store.project, [a!], 1)!;
    store.run(movePages, { pageIds: [a!], ...down });
    expect(store.project.chapters[0]?.pageIds).toEqual([b, a]);

    const across = nudgeTarget(store.project, [a!], 1)!;
    expect(across).toEqual({ chapterId: c2!.id, index: 0 });
    store.run(movePages, { pageIds: [a!], ...across });
    expect(store.project.chapters[1]?.pageIds[0]).toBe(a);

    const up = nudgeTarget(store.project, [a!], -1)!;
    expect(up).toEqual({ chapterId: c1!.id, index: 1 });
    expect(nudgeTarget(store.project, [b!], -1)).toBeNull();
    expect(nudgeTarget(store.project, [orderedPageIds(store.project).at(-1)!], 1)).toBeNull();
    expect(c).toBeDefined();
  });
});

describe('chapterDropIndex', () => {
  it('accounts for the removed chapter', () => {
    expect(chapterDropIndex(0, 2, true)).toBe(2);
    expect(chapterDropIndex(0, 2, false)).toBe(1);
    expect(chapterDropIndex(3, 0, false)).toBe(0);
    expect(chapterDropIndex(3, 1, true)).toBe(2);
  });
});

describe('isNoopMove', () => {
  it('detects drops that change nothing', () => {
    const project = createProject({ name: 'Noop', chapters: 2, pagesPerChapter: 3 });
    const [c1, c2] = project.chapters;
    const [a, b, c] = c1!.pageIds;
    expect(isNoopMove(project, [a!], { chapterId: c1!.id, index: 0 })).toBe(true);
    expect(isNoopMove(project, [a!], { chapterId: c1!.id, index: 1 })).toBe(true);
    expect(isNoopMove(project, [a!, b!], { chapterId: c1!.id, index: 2 })).toBe(true);
    expect(isNoopMove(project, [a!], { chapterId: c1!.id, index: 2 })).toBe(false);
    expect(isNoopMove(project, [c!], { chapterId: c2!.id, index: 0 })).toBe(false);
  });
});
