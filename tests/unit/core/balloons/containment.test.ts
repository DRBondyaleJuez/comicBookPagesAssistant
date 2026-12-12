import { describe, expect, it } from 'vitest';
import { CONTAIN_MARGIN, containFit, containMove, newBalloon } from '@core/balloons';
import {
  CommandError,
  DocumentStore,
  addElements,
  applyLayoutTemplate,
  moveDivider,
  moveElements,
  setContainment,
  setContainmentDefault,
  splitPanel,
} from '@core/commands';
import { boundingBox } from '@core/geometry';
import { builtinTemplates, computePanels } from '@core/layout';
import {
  CURRENT_SCHEMA_VERSION,
  createBalloonElement,
  createProject,
  createTextElement,
  loadProject,
  type TextElement,
  liveArea,
  orderedPageIds,
  type BalloonElement,
  type Point,
} from '@core/model';

const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

describe('containMove', () => {
  it('leaves a shape that is already inside alone', () => {
    expect(containMove(rect(10, 10, 20, 20), rect(0, 0, 100, 100))).toEqual({ x: 0, y: 0 });
  });

  it('pushes a shape back across the nearest edge of a convex panel', () => {
    const m = containMove(rect(90, 40, 20, 10), rect(0, 0, 100, 100))!;
    expect(m.x).toBeCloseTo(-10, 3);
    expect(m.y).toBeCloseTo(0, 3);
    const corner = containMove(rect(-5, -8, 20, 10), rect(0, 0, 100, 100))!;
    expect(corner.x).toBeCloseTo(5, 3);
    expect(corner.y).toBeCloseTo(8, 3);
  });

  it('works in a slanted (convex) panel', () => {
    const panel = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 40 },
      { x: 0, y: 80 },
    ];
    const m = containMove(rect(70, 40, 20, 10), panel)!;
    // Moved up until its bottom-left corner clears the slanted edge.
    const corner = { x: 70 + m.x, y: 50 + m.y };
    expect(corner.y).toBeLessThanOrEqual(80 - (corner.x * 40) / 100 + 1e-3);
    expect(Math.hypot(m.x, m.y)).toBeLessThan(15);
  });

  it('keeps a shape out of the notch of a non-convex (L-shaped) panel', () => {
    const L = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 60 },
      { x: 100, y: 60 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    // Straddling the inner corner: it must end up wholly in one arm.
    const shape = rect(30, 50, 20, 20);
    const m = containMove(shape, L)!;
    const moved = shape.map((p) => ({ x: p.x + m.x, y: p.y + m.y }));
    const inArm = (p: Point) => (p.x <= 40 + 1e-3 && p.y >= -1e-3) || (p.y >= 60 - 1e-3 && p.x <= 100 + 1e-3);
    expect(moved.every(inArm)).toBe(true);
    // The cheapest way out is 10 mm, down or left.
    expect(Math.hypot(m.x, m.y)).toBeCloseTo(10, 2);
  });

  it('returns null when the shape cannot fit, and containFit shrinks it', () => {
    const big = rect(0, 0, 50, 50);
    const panel = rect(0, 0, 30, 30);
    expect(containMove(big, panel)).toBeNull();
    const fit = containFit(big, panel, { x: 25, y: 25 })!;
    expect(fit.scale).toBeLessThanOrEqual(0.6);
    expect(fit.scale).toBeGreaterThan(0.55);
  });
});

describe('panel attachment', () => {
  function setup() {
    const store = new DocumentStore(createProject({ name: 'Contain' }));
    const pageId = orderedPageIds(store.project)[0]!;
    const live = liveArea(store.project.settings);
    const { edgeId } = store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 1, y: 0 },
    });
    const page = () => store.project.pages[pageId]!;
    const shapes = () => computePanels(page().layout, store.project.settings);
    const top = shapes().reduce((a, b) => (boundingBox(a.polygon).y < boundingBox(b.polygon).y ? a : b));
    const bottom = shapes().find((s) => s.id !== top.id)!;
    const get = (id: string) => page().elements.find((e) => e.id === id) as BalloonElement;
    return { store, pageId, edgeId, page, shapes, top, bottom, get };
  }

  const caption = (x: number, y: number) =>
    createBalloonElement({ x, y, width: 30, height: 12 }, 'Meanwhile', 'caption', {
      autoSize: false,
      containment: 'contain',
    });

  it('attaches to the panel it is dropped on and stays inside it', () => {
    const { store, pageId, top, get } = setup();
    const box = boundingBox(top.polygon);
    // Hanging off the top panel's left edge.
    const c = caption(box.x - 10, box.y + 10);
    store.run(addElements, { pageId, elements: [c] });
    const placed = get(c.id);
    expect(placed.containerPanelId).toBe(top.id);
    expect(placed.x).toBeCloseTo(box.x + CONTAIN_MARGIN, 2);
    expect(placed.y).toBeCloseTo(box.y + 10, 6);
  });

  it('follows its panel when a divider moves, in the same undo step', () => {
    const { store, pageId, edgeId, bottom, shapes, get } = setup();
    const box = boundingBox(bottom.polygon);
    const c = caption(box.x + 10, box.y + 10);
    store.run(addElements, { pageId, elements: [c] });
    const before = get(c.id);
    expect(before.containerPanelId).toBe(bottom.id);
    store.run(moveDivider, { pageId, edgeId, dx: 0, dy: -20, keepAngle: true });
    const moved = boundingBox(shapes().find((s) => s.id === bottom.id)!.polygon);
    const after = get(c.id);
    // Same place relative to the panel's bounds.
    const u = (before.x + before.width / 2 - box.x) / box.width;
    const v = (before.y + before.height / 2 - box.y) / box.height;
    expect(after.x + after.width / 2).toBeCloseTo(moved.x + u * moved.width, 3);
    expect(after.y + after.height / 2).toBeCloseTo(moved.y + v * moved.height, 3);
    store.undo();
    expect(get(c.id).y).toBeCloseTo(before.y, 6);
  });

  it('re-attaches when moved across panels, and floats free when set to float', () => {
    const { store, pageId, top, bottom, get } = setup();
    const b = boundingBox(bottom.polygon);
    const t = boundingBox(top.polygon);
    const c = caption(b.x + 10, b.y + 10);
    store.run(addElements, { pageId, elements: [c] });
    store.run(moveElements, { pageId, ids: [c.id], dx: 0, dy: t.y + 20 - (b.y + 10) });
    expect(get(c.id).containerPanelId).toBe(top.id);
    store.run(setContainment, { pageId, ids: [c.id], containment: 'float' });
    expect(get(c.id).containerPanelId).toBeUndefined();
    // A floating balloon ignores layout changes.
    const y = get(c.id).y;
    store.run(moveElements, { pageId, ids: [c.id], dx: 0, dy: 0.5 });
    expect(get(c.id).y).toBeCloseTo(y + 0.5, 6);
  });

  it('shrinks a balloon too big for its panel and lets its text shrink', () => {
    const { store, pageId, top, get } = setup();
    const box = boundingBox(top.polygon);
    const big = createBalloonElement(
      { x: box.x, y: box.y, width: box.width * 1.5, height: box.height * 0.5 },
      'Big',
      'speech',
      { autoSize: true, containment: 'contain' },
    );
    store.run(addElements, { pageId, elements: [{ ...big, autoSize: false }] });
    const placed = get(big.id);
    expect(placed.width).toBeLessThan(box.width);
    expect(placed.autoSize).toBe(false);
  });

  it('follows its panel through a template change', () => {
    const { store, pageId, bottom, shapes, get } = setup();
    const box = boundingBox(bottom.polygon);
    const c = caption(box.x + 10, box.y + 10);
    store.run(addElements, { pageId, elements: [c] });
    const rows = builtinTemplates().find((t) => t.id === 'tpl_builtin-rows-3')!;
    store.run(applyLayoutTemplate, { pageIds: [pageId], layout: rows.layout });
    const after = get(c.id);
    const panel = shapes().find((s) => s.id === after.containerPanelId);
    expect(panel).toBeDefined();
    // Still inside the panel it was carried to.
    const area = boundingBox(panel!.polygon);
    expect(after.x).toBeGreaterThanOrEqual(area.x);
    expect(after.y).toBeGreaterThanOrEqual(area.y);
    expect(after.y + after.height).toBeLessThanOrEqual(area.y + area.height);
  });

  it('sets the placement defaults of new balloons', () => {
    const { store } = setup();
    expect(newBalloon(store.project, 'caption', { x: 0, y: 0 }).containment).toBe('contain');
    expect(newBalloon(store.project, 'speech', { x: 0, y: 0 }).containment).toBe('float');
    store.run(setContainmentDefault, { target: 'speech', containment: 'clip' });
    expect(newBalloon(store.project, 'speech', { x: 0, y: 0 }).containment).toBe('clip');
    expect(() =>
      store.dispatch({
        type: 'element.setContainment',
        payload: { pageId: orderedPageIds(store.project)[0], ids: ['el_nope'], containment: 'clip' },
      }),
    ).toThrow(CommandError);
  });
});

describe('schema 8 migration', () => {
  it('lets old text float and adds placement defaults', () => {
    const project = createProject({ name: 'Old' });
    const pageId = orderedPageIds(project)[0]!;
    const old = JSON.parse(JSON.stringify({ ...project, schemaVersion: 7 }));
    delete old.containmentDefaults;
    const t = createTextElement({ x: 0, y: 0, width: 10, height: 10 }, 'Hi') as unknown as Record<
      string,
      unknown
    >;
    delete t.containment;
    old.pages[pageId].elements = [t];
    const loaded = loadProject(old);
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.containmentDefaults).toEqual({});
    expect((loaded.pages[pageId]!.elements[0] as TextElement).containment).toBe('float');
  });
});
