import { describe, expect, it } from 'vitest';
import { DocumentStore, updateSettings } from '@core/commands';
import { ADAPT_MODES, adaptPage, layoutIssues, type AdaptMode } from '@core/layout';
import {
  DEFAULT_TEXT_STYLE,
  ProjectSchema,
  createPage,
  createPanel,
  createProject,
  liveArea,
  newId,
  type BalloonElement,
  type LayoutNode,
  type Page,
  type ProjectSettings,
  type ShapeElement,
} from '@core/model';

const base: ProjectSettings = {
  unit: 'mm',
  dpi: 300,
  width: 210,
  height: 297,
  bleed: 3,
  padding: { top: 15, bottom: 15, left: 10, right: 10 },
  defaultGutter: 4,
  readingDirection: 'ltr',
  firstPageAlone: true,
};

function shape(x: number, y: number, width: number, height: number): ShapeElement {
  return {
    id: newId('element'),
    name: 'Box',
    type: 'shape',
    shape: 'rect',
    x,
    y,
    width,
    height,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    zLayer: 'above',
    points: [],
    fill: { type: 'color', color: '#ff0000' },
    stroke: { color: '#000000', width: 0.5, dash: [] },
    cornerRadius: 2,
    actsAsPanel: false,
    curves: [],
    closed: true,
    blendMode: 'normal',
    shadow: null,
    knockout: false,
  };
}

function balloon(): BalloonElement {
  return {
    id: newId('element'),
    name: 'Balloon',
    type: 'balloon',
    kind: 'speech',
    x: 120,
    y: 40,
    width: 50,
    height: 30,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    zLayer: 'above',
    text: 'Hi',
    style: { ...DEFAULT_TEXT_STYLE },
    fill: { type: 'color', color: '#ffffff' },
    stroke: { color: '#000000', width: 0.4, dash: [] },
    padding: 3,
    autoSize: false,
    aspect: 1.6,
    look: { points: 12, depth: 0.5, jitter: 0 },
    shadow: null,
    link: null,
    tails: [{ tip: { x: 110, y: 90 }, baseWidth: 8, bend: 0 }],
    containment: 'float',
  };
}

/** A page split by a full-height divider, with a T-junction divider to the right border. */
function splitPage(settings: ProjectSettings): Page {
  const live = liveArea(settings);
  const top = newId('node');
  const bottom = newId('node');
  const junction = newId('node');
  const right = newId('node');
  const vertical = newId('edge');
  const midX = live.x + live.width * 0.55;
  const jy = live.y + live.height * 0.4;
  const nodes: LayoutNode[] = [
    { id: top, x: midX, y: live.y, constraint: { type: 'border', side: 'top', t: 0.55 }, locked: false },
    {
      id: bottom,
      x: midX,
      y: live.y + live.height,
      constraint: { type: 'border', side: 'bottom', t: 0.55 },
      locked: false,
    },
    { id: junction, x: midX, y: jy, constraint: { type: 'edge', edgeId: vertical, t: 0.4 }, locked: false },
    {
      id: right,
      x: live.x + live.width,
      y: jy,
      constraint: { type: 'border', side: 'right', t: 0.4 },
      locked: false,
    },
  ];
  const page = createPage(settings);
  page.layout = {
    gutter: settings.defaultGutter,
    nodes,
    edges: [
      { id: vertical, a: top, b: bottom },
      { id: newId('edge'), a: junction, b: right },
    ],
    panels: [
      createPanel({ x: live.x + 20, y: live.y + 20 }),
      createPanel({ x: live.x + live.width - 20, y: live.y + 20 }),
    ],
  };
  page.elements = [shape(20, 30, 40, 20), balloon()];
  page.guides = { vertical: [105], horizontal: [148.5] };
  return page;
}

const targets: [string, ProjectSettings][] = [
  ['bigger', { ...base, width: 250, height: 350 }],
  ['smaller', { ...base, width: 148, height: 210 }],
  ['landscape', { ...base, width: 297, height: 210 }],
  ['more padding', { ...base, padding: { top: 40, bottom: 40, left: 30, right: 30 } }],
  ['tiny live area', { ...base, padding: { top: 140, bottom: 140, left: 100, right: 100 } }],
];

describe('adaptPage', () => {
  it('starts from a valid layout', () => {
    expect(layoutIssues(splitPage(base).layout, base)).toEqual([]);
  });

  for (const mode of ADAPT_MODES) {
    for (const [name, to] of targets) {
      it(`${mode}: keeps the layout graph valid (${name})`, () => {
        const page = splitPage(base);
        adaptPage(page, base, to, mode);
        expect(layoutIssues(page.layout, to)).toEqual([]);
        const live = liveArea(to);
        for (const panel of page.layout.panels) {
          expect(panel.seed.x).toBeGreaterThanOrEqual(live.x - 1e-6);
          expect(panel.seed.x).toBeLessThanOrEqual(live.x + live.width + 1e-6);
        }
      });
    }
  }

  it('keep: leaves elements and in-range nodes where they were', () => {
    const page = splitPage(base);
    const before = structuredClone(page);
    const to = { ...base, width: 250, height: 350 };
    adaptPage(page, base, to, 'keep');
    expect(page.elements).toEqual(before.elements);
    expect(page.layout.nodes[0]!.x).toBeCloseTo(before.layout.nodes[0]!.x);
    // The bottom node follows the bottom border.
    expect(page.layout.nodes[1]!.y).toBeCloseTo(liveArea(to).y + liveArea(to).height);
  });

  it('scale: resizes elements uniformly and keeps their proportions', () => {
    const page = splitPage(base);
    const to = { ...base, width: 297, height: 210 };
    adaptPage(page, base, to, 'scale');
    const s = Math.min(297 / 210, 210 / 297);
    const box = page.elements[0]!;
    expect(box.width).toBeCloseTo(40 * s);
    expect(box.height).toBeCloseTo(20 * s);
    const b = page.elements[1] as BalloonElement;
    expect(b.style.fontSize).toBeCloseTo(DEFAULT_TEXT_STYLE.fontSize * s);
    expect(b.tails[0]!.baseWidth).toBeCloseTo(8 * s);
  });

  it('refit: stretches the layout to the new live area', () => {
    const page = splitPage(base);
    const to = { ...base, width: 297, height: 210 };
    adaptPage(page, base, to, 'refit');
    const live = liveArea(to);
    expect(page.layout.nodes[0]!.x).toBeCloseTo(live.x + live.width * 0.55);
    expect(page.layout.nodes[2]!.y).toBeCloseTo(live.y + live.height * 0.4);
    expect(page.guides.vertical[0]).toBeCloseTo(297 / 2);
  });

  it('keep falls back to fitting when clamping would collapse the layout', () => {
    const page = splitPage(base);
    const to = { ...base, padding: { top: 15, bottom: 15, left: 10, right: 150 } };
    adaptPage(page, base, to, 'keep');
    expect(layoutIssues(page.layout, to)).toEqual([]);
  });
});

describe('settings.update with adaptation', () => {
  it.each<AdaptMode>(['scale', 'keep', 'refit'])('adapts every page in one undo step (%s)', (mode) => {
    const project = createProject({ name: 'Adapt', chapters: 1, pagesPerChapter: 2 });
    project.settings = base;
    const first = project.chapters[0]!.pageIds[0]!;
    project.pages[first] = { ...splitPage(base), id: first };
    const store = new DocumentStore(project);

    store.run(updateSettings, { patch: { width: 297, height: 210 }, adapt: mode });
    const after = store.project;
    expect(ProjectSchema.safeParse(after).success).toBe(true);
    for (const page of Object.values(after.pages))
      expect(layoutIssues(page.layout, after.settings)).toEqual([]);
    expect(store.history.entries.at(-1)?.label).toBe('Change page format');

    store.undo();
    expect(store.project.pages[first]).toEqual(project.pages[first]);
  });

  it('carries a default-gutter change to layouts that used the old default', () => {
    const project = createProject({ name: 'Gutter', chapters: 1, pagesPerChapter: 1 });
    const store = new DocumentStore(project);
    const old = project.settings.defaultGutter;
    store.run(updateSettings, { patch: { defaultGutter: old + 2 } });
    for (const page of Object.values(store.project.pages)) expect(page.layout.gutter).toBe(old + 2);
  });
});
