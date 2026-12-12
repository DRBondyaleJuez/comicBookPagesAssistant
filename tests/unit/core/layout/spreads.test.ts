import { describe, expect, it } from 'vitest';
import {
  builtinTemplates,
  facingPage,
  fitTransform,
  guidedFrames,
  instantiateLayout,
  sideOf,
  spreadGroups,
  spreadsOf,
  stepReader,
  type ReaderPosition,
} from '@core/layout';
import {
  createPage as newPage,
  defaultSettings,
  liveArea,
  type LayoutGraph,
  type ProjectSettings,
} from '@core/model';

type ReaderPositionLike = ReaderPosition;
const createPage = (settings: ProjectSettings, layout: LayoutGraph) =>
  newPage(settings, { layout: instantiateLayout(layout, liveArea(settings), settings.defaultGutter) });

describe('spreads', () => {
  it('pairs pages after a lone first page', () => {
    expect(spreadGroups(5)).toEqual([[0], [1, 2], [3, 4]]);
    expect(spreadGroups(4)).toEqual([[0], [1, 2], [3]]);
    expect(spreadGroups(4, false)).toEqual([
      [0, 1],
      [2, 3],
    ]);
    expect(spreadGroups(0)).toEqual([]);
  });

  it('puts pages on their sides for left-to-right books', () => {
    expect(spreadsOf(['a', 'b', 'c', 'd'], 'ltr')).toEqual([
      { left: null, right: 'a' },
      { left: 'b', right: 'c' },
      { left: 'd', right: null },
    ]);
  });

  it('mirrors right-to-left books', () => {
    expect(spreadsOf(['a', 'b', 'c', 'd'], 'rtl')).toEqual([
      { left: 'a', right: null },
      { left: 'c', right: 'b' },
      { left: null, right: 'd' },
    ]);
    expect(spreadsOf(['a', 'b', 'c'], 'rtl', false)).toEqual([
      { left: 'b', right: 'a' },
      { left: null, right: 'c' },
    ]);
  });

  it('finds the facing page and the side', () => {
    const pages = ['a', 'b', 'c', 'd'];
    expect(facingPage(pages, 'b', 'ltr')).toEqual({ page: 'c', side: 'right' });
    expect(facingPage(pages, 'c', 'ltr')).toEqual({ page: 'b', side: 'left' });
    expect(facingPage(pages, 'a', 'ltr')).toBeNull();
    expect(facingPage(pages, 'b', 'rtl')).toEqual({ page: 'c', side: 'left' });
    expect(sideOf(pages, 'a', 'ltr')).toBe('right');
    expect(sideOf(pages, 'a', 'rtl')).toBe('left');
    expect(sideOf(pages, 'z', 'ltr')).toBeNull();
  });
});

describe('guided view', () => {
  const settings = defaultSettings();
  const template = (slug: string) => builtinTemplates().find((t) => t.id === `tpl_builtin-${slug}`)!;

  it('has one frame per panel in reading order, inside the page', () => {
    const page = createPage(settings, template('grid-2x2').layout);
    const frames = guidedFrames(page, settings);
    expect(frames).toHaveLength(4);
    // Top-left, top-right, bottom-left, bottom-right.
    expect(frames[0]!.x).toBeLessThan(frames[1]!.x);
    expect(frames[0]!.y).toBeLessThan(frames[2]!.y);
    for (const f of frames) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.width).toBeLessThanOrEqual(settings.width + 1e-9);
      expect(f.y + f.height).toBeLessThanOrEqual(settings.height + 1e-9);
    }
  });

  it('reads right to left in manga', () => {
    const rtl = { ...settings, readingDirection: 'rtl' as const };
    const frames = guidedFrames(createPage(rtl, template('grid-2x2').layout), rtl);
    expect(frames[0]!.x).toBeGreaterThan(frames[1]!.x);
  });

  it('has no frames for a splash page', () => {
    expect(guidedFrames(createPage(settings, template('splash').layout), settings)).toEqual([]);
  });

  it('fits a frame on screen', () => {
    const t = fitTransform({ x: 10, y: 20, width: 100, height: 50 }, { width: 400, height: 400 }, 0);
    expect(t.scale).toBe(4);
    expect(t.x).toBe(-40);
    expect(10 * t.scale + t.x).toBe(0);
    // Centered vertically: 50 mm * 4 = 200 px in 400 px.
    expect(20 * t.scale + t.y).toBe(100);
  });
});

describe('stepReader', () => {
  const frames = [0, 3, 2];
  const framesOf = (i: number) => frames[i]!;
  const walk = (start: ReaderPositionLike, delta: 1 | -1) => {
    const out: string[] = [];
    let pos: ReaderPositionLike | null = start;
    while (pos) {
      out.push(`${pos.index}:${pos.frame}`);
      pos = stepReader(pos, delta, frames.length, framesOf);
    }
    return out;
  };

  it('shows each page whole, then panel by panel', () => {
    expect(walk({ index: 0, frame: -1 }, 1)).toEqual([
      '0:-1',
      '1:-1',
      '1:0',
      '1:1',
      '1:2',
      '2:-1',
      '2:0',
      '2:1',
    ]);
  });

  it('goes back into the previous page at its last panel', () => {
    expect(walk({ index: 2, frame: 1 }, -1)).toEqual([
      '2:1',
      '2:0',
      '2:-1',
      '1:2',
      '1:1',
      '1:0',
      '1:-1',
      '0:-1',
    ]);
  });

  it('moves page by page without guided frames', () => {
    expect(stepReader({ index: 1, frame: -1 }, 1, 3)).toEqual({ index: 2, frame: -1 });
    expect(stepReader({ index: 2, frame: -1 }, 1, 3)).toBeNull();
    expect(stepReader({ index: 0, frame: -1 }, -1, 3)).toBeNull();
  });
});

describe('where spreads start', () => {
  it('schema 12 projects start with the first page alone', async () => {
    const { createProject, loadProject } = await import('@core/model');
    const project = createProject({ name: 'Old' });
    const { firstPageAlone, ...settings12 } = project.settings;
    void firstPageAlone;
    const loaded = loadProject(
      JSON.parse(JSON.stringify({ ...project, schemaVersion: 12, settings: settings12 })),
    );
    expect(loaded.settings.firstPageAlone).toBe(true);
  });

  it('print PDF spreads follow the setting', async () => {
    const { pdfLayout } = await import('@core/export');
    const base = {
      settings: { width: 100, height: 150, bleed: 3, firstPageAlone: false },
      includeBleed: false,
      cropMarks: false,
      spreads: true,
      direction: 'ltr' as const,
      pageCount: 4,
      chapters: [],
    };
    expect(pdfLayout(base).sheets.map((s) => s.images.map((i) => i.page))).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });
});
