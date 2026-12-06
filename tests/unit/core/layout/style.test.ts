import { describe, expect, it } from 'vitest';
import { DocumentStore, setLayoutGutter, splitPanelGrid, updatePanels, addDividerPath } from '@core/commands';
import {
  ROUGH_AMPLITUDE,
  computeLayout,
  computePanels,
  extendPolygon,
  panelBorderSides,
  panelMetrics,
  panelOutlines,
  roughPolygon,
  roundedPolygon,
  rowGutterRatio,
  shrinkPolygon,
} from '@core/layout';
import { boundingBox, distanceToSegment, signedArea } from '@core/geometry';
import { createPanel, createProject, liveArea, orderedPageIds } from '@core/model';

function setup() {
  const project = createProject({ name: 'Style' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  const settings = project.settings;
  const live = liveArea(settings);
  const layout = () => store.project.pages[pageId]!.layout;
  const at = (fx: number, fy: number) => ({ x: live.x + live.width * fx, y: live.y + live.height * fy });
  return { store, pageId, settings, live, layout, at };
}

describe('panels extending to trim and bleed', () => {
  it('a whole-page panel bleeds to the bleed box on every side', () => {
    const { store, pageId, settings, layout } = setup();
    const id = layout().panels[0]!.id;
    store.run(updatePanels, {
      pageId,
      panelIds: [id],
      patch: { extent: { top: 'bleed', right: 'bleed', bottom: 'bleed', left: 'bleed' } },
    });
    const box = boundingBox(computePanels(layout(), settings)[0]!.polygon);
    expect(box.x).toBeCloseTo(-settings.bleed);
    expect(box.y).toBeCloseTo(-settings.bleed);
    expect(box.width).toBeCloseTo(settings.width + 2 * settings.bleed);
    expect(box.height).toBeCloseTo(settings.height + 2 * settings.bleed);
  });

  it('keeps the gutter straight up to the trim between two columns', () => {
    const { store, pageId, settings, layout, live } = setup();
    const id = layout().panels[0]!.id;
    store.run(splitPanelGrid, { pageId, panelId: id, axis: 'columns', ratios: [1, 1] });
    const ids = layout().panels.map((p) => p.id);
    store.run(updatePanels, { pageId, panelIds: ids, patch: { extent: { top: 'trim' } } });
    const [a, b] = computePanels(layout(), settings)
      .map((s) => boundingBox(s.polygon))
      .sort((x, y) => x.x - y.x);
    expect(a!.y).toBeCloseTo(0);
    expect(b!.y).toBeCloseTo(0);
    expect(b!.x - (a!.x + a!.width)).toBeCloseTo(layout().gutter);
    // Sides that stay on the live area do not move.
    expect(a!.x).toBeCloseTo(live.x);
    expect(a!.y + a!.height).toBeCloseTo(live.y + live.height);
  });

  it('slides along a slanted gutter', () => {
    const { store, pageId, settings, layout, at } = setup();
    store.run(addDividerPath, { pageId, points: [at(0.4, 0), at(0.6, 1)], snap: 1 });
    const ids = layout().panels.map((p) => p.id);
    store.run(updatePanels, { pageId, panelIds: ids, patch: { extent: { top: 'bleed' } } });
    const live = liveArea(settings);
    const raw = computeLayout(layout(), live).panels;
    for (const shape of computePanels(layout(), settings)) {
      const before = raw.find((r) => r.id === shape.id)!.polygon;
      // Every new top vertex lies on the line through its old gutter side.
      const moved = shape.polygon.filter((p) => Math.abs(p.y + settings.bleed) < 1e-6);
      expect(moved).toHaveLength(2);
      for (const p of moved) {
        const onLine = before.some((q, i) => {
          const r = before[(i + 1) % before.length]!;
          if (Math.abs(r.y - q.y) < 1e-6) return false;
          // Extend the side q→r and check p sits on that line.
          const cross = (r.x - q.x) * (p.y - q.y) - (r.y - q.y) * (p.x - q.x);
          return Math.abs(cross) < 1e-6 * Math.hypot(r.x - q.x, r.y - q.y) * 100;
        });
        expect(onLine).toBe(true);
      }
    }
  });

  it('only reports the sides a panel actually runs along', () => {
    const { live } = setup();
    const tri = [
      { x: live.x, y: live.y },
      { x: live.x + 50, y: live.y + 50 },
      { x: live.x, y: live.y + 50 },
    ];
    expect(panelBorderSides(tri, live)).toEqual(['left']);
    expect(extendPolygon(tri, live, { top: -3, right: null, bottom: null, left: null })).toEqual(tri);
  });
});

describe('border looks', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 40, y: 30 },
    { x: 0, y: 30 },
  ];

  it('rounded corners stay inside the outline', () => {
    const pts = roundedPolygon(square, 5);
    expect(pts.length).toBeGreaterThan(square.length * 4);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-9);
      expect(p.x).toBeLessThanOrEqual(40 + 1e-9);
    }
    // The corner is cut off: the arc comes no closer to it than r(√2 - 1).
    const nearest = Math.min(...pts.map((p) => Math.hypot(p.x, p.y)));
    expect(nearest).toBeCloseTo(5 * (Math.SQRT2 - 1), 3);
  });

  it('inked borders wobble a little and the same way every time', () => {
    const a = roughPolygon(square, 1, 'panel_x');
    const b = roughPolygon(square, 1, 'panel_x');
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(square.length);
    for (const p of a) {
      const d = Math.min(
        ...square.map((q, i) => distanceToSegment(p, q, square[(i + 1) % square.length]!)),
      );
      expect(d).toBeLessThanOrEqual(ROUGH_AMPLITUDE + 1e-9);
    }
    for (const c of square) expect(a).toContainEqual(c);
    expect(roughPolygon(square, 1, 'panel_y')).not.toEqual(a);
  });

  it('shrinks a polygon evenly on every side', () => {
    expect(boundingBox(shrinkPolygon(square, 2)!)).toEqual({ x: 2, y: 2, width: 36, height: 26 });
    expect(shrinkPolygon(square, 15)).toBeNull();
    // An L shape keeps its notch.
    const l = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 30 },
      { x: 0, y: 30 },
    ];
    const inner = shrinkPolygon(l, 1)!;
    expect(boundingBox(inner)).toEqual({ x: 1, y: 1, width: 38, height: 28 });
    expect(Math.abs(signedArea(inner))).toBeCloseTo(38 * 8 + 8 * 20, 0);
  });

  it('a double border draws an inner line inside the panel', () => {
    const panel = createPanel({ x: 20, y: 15 }, { borderEffect: { rough: 0, double: true } });
    const { outer, inner } = panelOutlines(panel, square);
    expect(inner).not.toBeNull();
    expect(Math.abs(signedArea(inner!))).toBeLessThan(Math.abs(signedArea(outer)));
    const none = panelOutlines({ ...panel, border: { ...panel.border, width: 0 } }, square);
    expect(none.inner).toBeNull();
  });
});

describe('gutters and metrics', () => {
  it('a row ratio widens only the gutters between rows', () => {
    const { store, pageId, layout, live } = setup();
    const id = layout().panels[0]!.id;
    store.run(splitPanelGrid, { pageId, panelId: id, axis: 'rows', ratios: [1, 1] });
    const top = layout().panels[0]!.id;
    store.run(splitPanelGrid, { pageId, panelId: top, axis: 'columns', ratios: [1, 1] });
    expect(rowGutterRatio(layout(), live)).toBe(1);

    store.run(setLayoutGutter, { pageId, gutter: 4, rowRatio: 2 });
    expect(layout().gutter).toBe(4);
    expect(rowGutterRatio(layout(), live)).toBeCloseTo(2);
    const gutters = layout().edges.map((e) => e.gutter ?? layout().gutter).sort();
    expect(gutters).toEqual([4, 8]);

    // Changing a single divider breaks the ratio; setting one again resets every divider.
    store.run(setLayoutGutter, { pageId, gutter: 4, rowRatio: 1 });
    expect(layout().edges.every((e) => e.gutter === undefined)).toBe(true);
  });

  it('reports a panel size and its share of the page', () => {
    const { settings, layout, live } = setup();
    const shape = computePanels(layout(), settings)[0]!;
    const m = panelMetrics(shape.polygon, settings);
    expect(m.width).toBeCloseTo(live.width);
    expect(m.height).toBeCloseTo(live.height);
    expect(m.pageShare).toBeCloseTo((live.width * live.height) / (settings.width * settings.height));
  });
});
