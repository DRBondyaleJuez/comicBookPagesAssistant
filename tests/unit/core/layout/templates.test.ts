import { describe, expect, it } from 'vitest';
import {
  CommandError,
  DocumentStore,
  addTemplate,
  applyLayoutTemplate,
  removeTemplate,
  splitPanelGrid,
  updatePanels,
} from '@core/commands';
import {
  builtinTemplates,
  computeLayout,
  instantiateLayout,
  layoutHasContent,
  normalizeLayout,
  panelReadingOrder,
  validateLayout,
} from '@core/layout';
import { boundingBox } from '@core/geometry';
import {
  createProject,
  liveArea,
  orderedPageIds,
  type AssetId,
  type Fill,
  type LayoutTemplate,
  type TemplateId,
} from '@core/model';

const byId = (slug: string) => builtinTemplates().find((t) => t.id === `tpl_builtin-${slug}`)!;

function setup() {
  const project = createProject({ name: 'Templates', pagesPerChapter: 3 });
  const store = new DocumentStore(project);
  const pageIds = orderedPageIds(project);
  const live = liveArea(project.settings);
  const layout = (i = 0) => store.project.pages[pageIds[i]!]!.layout;
  return { store, pageIds, live, layout };
}

const imageFill = (n: number): Fill => ({
  type: 'image',
  image: {
    assetId: `ast_${n}` as AssetId,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    rotation: 0,
    flipX: false,
    flipY: false,
    opacity: 1,
    blendMode: 'normal',
    adjustments: [],
  },
});

describe('built-in templates', () => {
  it('has at least 16 across every category, all valid on a real page', () => {
    const all = builtinTemplates();
    expect(all.length).toBeGreaterThanOrEqual(16);
    expect(new Set(all.map((t) => t.category))).toEqual(new Set(['grid', 'action', 'manga', 'splash']));
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    const { live, layout } = setup();
    for (const t of all) {
      const placed = instantiateLayout(t.layout, live, layout().gutter);
      expect(validateLayout(placed, live, { minPanelSize: 2 }), t.name).toEqual([]);
      expect(placed.panels.length, t.name).toBe(computeLayout(placed, live).panels.length);
    }
  });

  it('builds the expected panel counts', () => {
    const { live } = setup();
    const count = (slug: string) => instantiateLayout(byId(slug).layout, live, 3).panels.length;
    expect(count('splash')).toBe(1);
    expect(count('rows-3')).toBe(3);
    expect(count('grid-2x2')).toBe(4);
    expect(count('grid-3x3')).toBe(9);
    expect(count('big-top-3')).toBe(4);
    expect(count('conversation')).toBe(8);
    expect(count('l-shape')).toBe(4);
  });

  it('stores positions in 0..1 so they fit any page', () => {
    for (const t of builtinTemplates()) {
      for (const n of t.layout.nodes) {
        expect(n.x).toBeGreaterThanOrEqual(-1e-9);
        expect(n.x).toBeLessThanOrEqual(1 + 1e-9);
        expect(n.y).toBeGreaterThanOrEqual(-1e-9);
        expect(n.y).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });
});

describe('normalizing and reading order', () => {
  it('round-trips a page layout through template space', () => {
    const { store, pageIds, live, layout } = setup();
    store.run(splitPanelGrid, {
      pageId: pageIds[0]!,
      panelId: layout().panels[0]!.id,
      axis: 'rows',
      ratios: [1, 2],
    });
    const template = normalizeLayout(layout(), live);
    const again = instantiateLayout(template, live, layout().gutter);
    const boxes = (l: typeof again) =>
      computeLayout(l, live)
        .panels.map((p) => boundingBox(p.polygon))
        .sort((a, b) => a.y - b.y);
    const a = boxes(layout());
    const b = boxes(again);
    expect(b).toHaveLength(2);
    b.forEach((box, i) => {
      expect(box.y).toBeCloseTo(a[i]!.y, 6);
      expect(box.height).toBeCloseTo(a[i]!.height, 6);
    });
    // Fresh ids everywhere.
    expect(again.panels.some((p) => layout().panels.some((q) => q.id === p.id))).toBe(false);
  });

  it('orders panels in rows, then by reading direction', () => {
    const { live } = setup();
    const grid = instantiateLayout(byId('grid-2x2').layout, live, 3);
    const center = (id: string) => {
      const s = computeLayout(grid, live).panels.find((p) => p.id === id)!;
      const box = boundingBox(s.polygon);
      return {
        x: box.x + box.width / 2 > live.x + live.width / 2,
        y: box.y + box.height / 2 > live.y + live.height / 2,
      };
    };
    expect(panelReadingOrder(grid, live, 'ltr').map(center)).toEqual([
      { x: false, y: false },
      { x: true, y: false },
      { x: false, y: true },
      { x: true, y: true },
    ]);
    expect(panelReadingOrder(grid, live, 'rtl').map(center)[0]).toEqual({ x: true, y: false });
  });
});

describe('applying templates', () => {
  it('keeps panel images in reading order and relinks balloons', () => {
    const { store, pageIds, live, layout } = setup();
    const pageId = pageIds[0]!;
    store.run(applyLayoutTemplate, { pageIds: [pageId], layout: byId('rows-3').layout });
    const order = panelReadingOrder(layout(), live);
    // Put an image in the first two panels and a note in the third.
    store.run(updatePanels, { pageId, panelIds: [order[0]!], patch: { fill: imageFill(1) } });
    store.run(updatePanels, { pageId, panelIds: [order[1]!], patch: { fill: imageFill(2) } });
    store.run(updatePanels, { pageId, panelIds: [order[2]!], patch: { notes: 'Reveal' } });
    expect(layoutHasContent(layout())).toBe(true);

    store.run(applyLayoutTemplate, { pageIds: [pageId], layout: byId('grid-2x2').layout });
    const next = panelReadingOrder(layout(), live).map((id) => layout().panels.find((p) => p.id === id)!);
    expect(next).toHaveLength(4);
    expect(next[0]!.fill).toEqual(imageFill(1));
    expect(next[1]!.fill).toEqual(imageFill(2));
    expect(next[2]!.notes).toBe('Reveal');
    expect(next[3]!.fill.type).toBe('none');

    store.undo();
    expect(panelReadingOrder(layout(), live)).toEqual(order);
  });

  it('applies to several pages in one undo step', () => {
    const { store, pageIds, layout } = setup();
    store.run(applyLayoutTemplate, { pageIds, layout: byId('grid-3x3').layout, name: 'Nine' });
    expect(pageIds.map((_, i) => layout(i).panels.length)).toEqual([9, 9, 9]);
    expect(store.history.entries.at(-1)!.label).toBe('Apply Nine to 3 pages');
    store.undo();
    expect(pageIds.map((_, i) => layout(i).panels.length)).toEqual([1, 1, 1]);
  });

  it('saves and deletes project templates', () => {
    const { store, live, layout } = setup();
    const template: LayoutTemplate = {
      id: 'tpl_mine' as TemplateId,
      name: 'Mine',
      category: 'mine',
      layout: normalizeLayout(layout(), live),
    };
    store.run(addTemplate, { template });
    expect(store.project.templates).toHaveLength(1);
    expect(() => store.run(addTemplate, { template })).toThrow(CommandError);
    expect(() =>
      store.run(addTemplate, { template: { ...template, id: 'tpl_builtin-x' as TemplateId } }),
    ).toThrow(CommandError);
    store.run(removeTemplate, { id: template.id });
    expect(store.project.templates).toHaveLength(0);
  });
});
