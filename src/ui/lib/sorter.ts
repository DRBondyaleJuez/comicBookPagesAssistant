import type { ChapterId, PageId, Project } from '@core/model';

export type SorterRow =
  | { kind: 'chapter'; key: string; chapterId: ChapterId; chapterIndex: number; height: number }
  | {
      kind: 'pages';
      key: string;
      chapterId: ChapterId;
      /** One page in list view, up to `columns` in grid view. */
      pageIds: PageId[];
      /** Index of the first page within its chapter. */
      startIndex: number;
      height: number;
    };

export interface RowLayout {
  rows: SorterRow[];
  /** Top offset of each row. */
  offsets: number[];
  total: number;
}

export function buildRows(
  project: Project,
  opts: { columns: number; headerHeight: number; pageRowHeight: number },
): RowLayout {
  const rows: SorterRow[] = [];
  project.chapters.forEach((chapter, chapterIndex) => {
    rows.push({
      kind: 'chapter',
      key: `c:${chapter.id}`,
      chapterId: chapter.id,
      chapterIndex,
      height: opts.headerHeight,
    });
    if (chapter.collapsed) return;
    for (let i = 0; i < chapter.pageIds.length; i += opts.columns) {
      const pageIds = chapter.pageIds.slice(i, i + opts.columns);
      rows.push({
        kind: 'pages',
        key: `p:${pageIds[0]}`,
        chapterId: chapter.id,
        pageIds,
        startIndex: i,
        height: opts.pageRowHeight,
      });
    }
  });
  const offsets: number[] = [];
  let y = 0;
  for (const row of rows) {
    offsets.push(y);
    y += row.height;
  }
  return { rows, offsets, total: y };
}

/** Indices [start, end) of rows intersecting the viewport, plus overscan. */
export function visibleRange(
  layout: RowLayout,
  scrollTop: number,
  viewport: number,
  overscan = 4,
): [number, number] {
  const { rows, offsets } = layout;
  let start = 0;
  let lo = 0;
  let hi = rows.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((offsets[mid] ?? 0) + (rows[mid]?.height ?? 0) <= scrollTop) lo = mid + 1;
    else {
      start = mid;
      hi = mid - 1;
    }
  }
  if (lo > rows.length - 1) start = rows.length;
  let end = start;
  while (end < rows.length && (offsets[end] ?? 0) < scrollTop + viewport) end++;
  return [Math.max(0, start - overscan), Math.min(rows.length, end + overscan)];
}

/** Shift-click: every page between the anchor and the target in reading order. */
export function selectRange(ordered: readonly PageId[], anchor: PageId, target: PageId): PageId[] {
  const a = ordered.indexOf(anchor);
  const b = ordered.indexOf(target);
  if (a < 0 || b < 0) return [target];
  const [from, to] = a < b ? [a, b] : [b, a];
  return ordered.slice(from, to + 1);
}

/** Selected pages in reading order. */
export function inReadingOrder(project: Project, ids: Iterable<PageId>): PageId[] {
  const set = new Set(ids);
  return project.chapters.flatMap((c) => c.pageIds.filter((id) => set.has(id)));
}

export interface MoveTarget {
  chapterId: ChapterId;
  /** Insertion index, counted before the moved pages are removed (as page.move expects). */
  index: number;
}

/**
 * Where a selection lands when nudged one step up or down in reading order,
 * crossing chapter boundaries. Returns null at the very start or end.
 */
export function nudgeTarget(project: Project, selected: PageId[], dir: -1 | 1): MoveTarget | null {
  const moving = new Set(selected);
  const ordered = project.chapters.flatMap((c) => c.pageIds.map((id) => ({ id, chapterId: c.id })));
  const positions = ordered.map((p, i) => (moving.has(p.id) ? i : -1)).filter((i) => i >= 0);
  if (positions.length === 0) return null;

  if (dir === -1) {
    const first = positions[0]!;
    const firstChapter = ordered[first]!.chapterId;
    const chapter = project.chapters.find((c) => c.id === firstChapter)!;
    const idxInChapter = chapter.pageIds.indexOf(ordered[first]!.id);
    if (idxInChapter > 0) return { chapterId: chapter.id, index: idxInChapter - 1 };
    const ci = project.chapters.indexOf(chapter);
    const prev = project.chapters[ci - 1];
    return prev ? { chapterId: prev.id, index: prev.pageIds.length } : null;
  }

  const last = positions[positions.length - 1]!;
  const lastChapter = ordered[last]!.chapterId;
  const chapter = project.chapters.find((c) => c.id === lastChapter)!;
  const idxInChapter = chapter.pageIds.indexOf(ordered[last]!.id);
  if (idxInChapter < chapter.pageIds.length - 1) return { chapterId: chapter.id, index: idxInChapter + 2 };
  const ci = project.chapters.indexOf(chapter);
  const next = project.chapters[ci + 1];
  return next ? { chapterId: next.id, index: 0 } : null;
}

/** chapter.reorder index for dropping chapter `from` before/after chapter `target`. */
export function chapterDropIndex(from: number, target: number, after: boolean): number {
  const dest = after ? target + 1 : target;
  return from < dest ? dest - 1 : dest;
}

/** True when moving `ids` to `target` would leave every chapter's order unchanged. */
export function isNoopMove(project: Project, ids: readonly PageId[], target: MoveTarget): boolean {
  const ti = project.chapters.findIndex((c) => c.id === target.chapterId);
  const chapter = project.chapters[ti];
  if (!chapter) return true;
  const moving = new Set(ids);
  const before = chapter.pageIds.slice(0, target.index).filter((id) => moving.has(id)).length;
  const result = project.chapters.map((c) => c.pageIds.filter((id) => !moving.has(id)));
  const list = result[ti]!;
  list.splice(Math.min(Math.max(target.index - before, 0), list.length), 0, ...ids);
  return result.every((pages, i) => {
    const original = project.chapters[i]!.pageIds;
    return pages.length === original.length && pages.every((id, j) => id === original[j]);
  });
}
