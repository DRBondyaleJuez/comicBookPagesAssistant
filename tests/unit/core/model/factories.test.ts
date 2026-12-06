import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  PAGE_PRESETS,
  ProjectSchema,
  checkIntegrity,
  createChapter,
  createPage,
  createProject,
  defaultSettings,
  getChapterOfPage,
  isIdOf,
  liveArea,
  newId,
  orderedPageIds,
  pageCount,
  pageNumber,
  settingsFromPreset,
  type Element,
  ElementSchema,
} from '@core/model';

describe('ids', () => {
  it('prefixes ids by kind and keeps them unique', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newId('page')));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(isIdOf('page', id)).toBe(true);
    expect(isIdOf('chapter', newId('page'))).toBe(false);
  });
});

describe('factories', () => {
  it('creates a valid project with the requested structure', () => {
    const project = createProject({ name: 'Test', chapters: 3, pagesPerChapter: 4 });
    expect(() => ProjectSchema.parse(project)).not.toThrow();
    expect(project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(project.chapters).toHaveLength(3);
    expect(pageCount(project)).toBe(12);
    expect(checkIntegrity(project)).toEqual([]);
  });

  it('always creates at least one chapter', () => {
    const project = createProject({ name: 'Empty', chapters: 0, pagesPerChapter: 0 });
    expect(project.chapters).toHaveLength(1);
    expect(ProjectSchema.safeParse(project).success).toBe(true);
  });

  it('starts a page with one panel centered in the live area', () => {
    const settings = defaultSettings();
    const page = createPage(settings);
    const live = liveArea(settings);
    expect(page.layout.panels).toHaveLength(1);
    expect(page.layout.nodes).toHaveLength(0);
    expect(page.layout.panels[0]?.seed).toEqual({ x: live.x + live.width / 2, y: live.y + live.height / 2 });
    expect(page.layout.gutter).toBe(settings.defaultGutter);
  });

  it('cycles chapter colors', () => {
    expect(createChapter('a', 0).color).not.toBe(createChapter('b', 1).color);
    expect(createChapter('a', 0).color).toBe(createChapter('c', 8).color);
  });

  it('builds valid settings from every preset', () => {
    for (const preset of PAGE_PRESETS) {
      const project = createProject({ name: preset.name, settings: settingsFromPreset(preset) });
      expect(ProjectSchema.safeParse(project).success, preset.id).toBe(true);
      const live = liveArea(project.settings);
      expect(live.width, preset.id).toBeGreaterThan(0);
      expect(live.height, preset.id).toBeGreaterThan(0);
    }
  });
});

describe('selectors', () => {
  it('orders pages by chapter and numbers them from 1', () => {
    const project = createProject({ name: 'Order', chapters: 2, pagesPerChapter: 2 });
    const ids = orderedPageIds(project);
    expect(ids).toHaveLength(4);
    expect(pageNumber(project, ids[2]!)).toBe(3);
    expect(getChapterOfPage(project, ids[3]!)?.id).toBe(project.chapters[1]?.id);
  });

  it('computes the live area inside the padding', () => {
    const s = {
      ...defaultSettings(),
      width: 200,
      height: 300,
      padding: { top: 10, bottom: 20, left: 5, right: 15 },
    };
    expect(liveArea(s)).toEqual({ x: 5, y: 10, width: 180, height: 270 });
  });
});

describe('schema', () => {
  it('round-trips through JSON', () => {
    const project = createProject({ name: 'Round trip', chapters: 2, pagesPerChapter: 3 });
    const parsed = ProjectSchema.parse(JSON.parse(JSON.stringify(project)));
    expect(parsed).toEqual(project);
  });

  it('rejects bad data', () => {
    const project = createProject({ name: 'Bad' });
    expect(ProjectSchema.safeParse({ ...project, name: '' }).success).toBe(false);
    expect(ProjectSchema.safeParse({ ...project, chapters: [] }).success).toBe(false);
    expect(ProjectSchema.safeParse({ ...project, settings: { ...project.settings, dpi: 5 } }).success).toBe(
      false,
    );
  });

  it('validates nested groups', () => {
    const base = {
      name: '',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      zLayer: 'above' as const,
    };
    const rect: Element = {
      ...base,
      id: newId('element'),
      type: 'shape',
      shape: 'rect',
      points: [],
      fill: { type: 'color', color: '#ff0000' },
      stroke: { color: '#000000', width: 0.5, dash: [] },
      cornerRadius: 0,
      actsAsPanel: false,
      curves: [],
      closed: true,
      blendMode: 'normal',
      shadow: null,
      knockout: false,
    };
    const group: Element = {
      ...base,
      id: newId('element'),
      type: 'group',
      children: [rect, { ...base, id: newId('element'), type: 'group', children: [rect] }],
    };
    expect(ElementSchema.safeParse(group).success).toBe(true);
    expect(ElementSchema.safeParse({ ...group, children: [{ ...rect, type: 'nope' }] }).success).toBe(false);
  });
});

describe('integrity', () => {
  it('flags pages listed twice, orphans and dangling edges', () => {
    const project = createProject({ name: 'Broken', chapters: 2, pagesPerChapter: 1 });
    const [c1, c2] = project.chapters;
    const pageId = c1!.pageIds[0]!;
    c2!.pageIds.push(pageId);
    const orphan = createPage(project.settings);
    project.pages[orphan.id] = orphan;
    orphan.layout.edges.push({ id: newId('edge'), a: newId('node'), b: newId('node') });

    const codes = checkIntegrity(project).map((i) => i.code);
    expect(codes).toContain('page-in-two-chapters');
    expect(codes).toContain('orphan-page');
    expect(codes).toContain('dangling-edge');
  });

  it('flags padding that leaves no live area', () => {
    const project = createProject({ name: 'Tight' });
    project.settings.padding = { top: 200, bottom: 200, left: 0, right: 0 };
    expect(checkIntegrity(project).map((i) => i.code)).toContain('no-live-area');
  });
});

describe('checkSettings', () => {
  it('accepts defaults and flags impossible padding and gutters', async () => {
    const { checkSettings } = await import('@core/model');
    const s = defaultSettings();
    expect(checkSettings(s)).toEqual([]);
    expect(checkSettings({ ...s, padding: { ...s.padding, left: s.width, right: 1 } })[0]?.field).toBe(
      'padding',
    );
    expect(checkSettings({ ...s, padding: { ...s.padding, top: s.height } })[0]?.field).toBe('padding');
    expect(checkSettings({ ...s, defaultGutter: 100 })[0]?.field).toBe('defaultGutter');
    expect(checkSettings({ ...s, dpi: 10 })[0]?.field).toBe('dpi');
  });
});
