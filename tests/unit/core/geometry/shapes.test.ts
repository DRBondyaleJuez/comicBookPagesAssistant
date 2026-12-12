import { createGradient } from '@core/fill';
import { describe, expect, it } from 'vitest';
import { DocumentStore, CommandError, addElements, setShapeGeometry, updateShapes } from '@core/commands';
import {
  burstPoints,
  fitPath,
  fitPoints,
  pageToShapeFrame,
  reframeShape,
  shapeNodes,
  shapePointToPage,
} from '@core/geometry';
import {
  createProject,
  createShapeElement,
  loadProject,
  orderedPageIds,
  type ShapeElement,
} from '@core/model';

describe('shape geometry', () => {
  it('bursts have two points per spike, stay in their box and are seeded', () => {
    const burst = { points: 9, innerRadius: 0.4, jitter: 0.8 };
    const a = burstPoints(burst, 'el_a');
    expect(a).toHaveLength(18);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(1);
    }
    expect(burstPoints(burst, 'el_a')).toEqual(a);
    expect(burstPoints(burst, 'el_b')).not.toEqual(a);
    // No jitter: a regular star with the first spike straight up.
    const star = burstPoints({ points: 5, innerRadius: 0.5, jitter: 0 }, 'x');
    expect(star[0]!.x).toBeCloseTo(0.5);
    expect(star[0]!.y).toBeCloseTo(0);
    expect(Math.hypot(star[1]!.x - 0.5, star[1]!.y - 0.5)).toBeCloseTo(0.25);
  });

  it('fits drawn points into a normalized box', () => {
    const { box, points, curves } = fitPoints([
      { x: 10, y: 20 },
      { x: 30, y: 20 },
      { x: 20, y: 60 },
    ]);
    expect(box).toEqual({ x: 10, y: 20, width: 20, height: 40 });
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0.5, y: 1 },
    ]);
    expect(curves).toEqual([]);
    // Handles count toward the box, and flat paths keep a minimum size.
    const flat = fitPath([
      { p: { x: 0, y: 5 }, in: null, out: { x: 5, y: 0 } },
      { p: { x: 10, y: 5 }, in: null, out: null },
    ]);
    expect(flat.box).toEqual({ x: 0, y: 0, width: 10, height: 5 });
    expect(flat.curves[0]!.out).toEqual({ x: 0.5, y: 0 });
  });

  it('reframing a rotated shape keeps its points where they were on the page', () => {
    const shape = createShapeElement({ x: 50, y: 40, width: 30, height: 20 }, 'polygon', {
      rotation: 30,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0.5 },
        { x: 0, y: 1 },
      ],
    });
    const before = shape.points.map((q) => shapePointToPage(shape, q));
    // Drag the middle point far out to the right (in page space).
    const target = { x: before[1]!.x + 25, y: before[1]!.y - 10 };
    const nodes = shapeNodes(shape);
    nodes[1] = { p: pageToShapeFrame(shape, target), in: null, out: null };
    const next: ShapeElement = { ...shape, ...reframeShape(shape, nodes) };
    const after = next.points.map((q) => shapePointToPage(next, q));
    expect(after[0]!.x).toBeCloseTo(before[0]!.x, 6);
    expect(after[0]!.y).toBeCloseTo(before[0]!.y, 6);
    expect(after[2]!.x).toBeCloseTo(before[2]!.x, 6);
    expect(after[1]!.x).toBeCloseTo(target.x, 6);
    expect(after[1]!.y).toBeCloseTo(target.y, 6);
    expect(next.width).toBeGreaterThan(shape.width);
  });
});

describe('shape commands', () => {
  function setup() {
    const project = createProject({ name: 'Shapes' });
    const store = new DocumentStore(project);
    const pageId = orderedPageIds(project)[0]!;
    const star = createShapeElement({ x: 10, y: 10, width: 40, height: 40 }, 'star', {
      burst: { points: 12, innerRadius: 0.5, jitter: 0.2 },
    });
    const poly = createShapeElement({ x: 60, y: 10, width: 40, height: 40 }, 'polygon', {
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ],
    });
    store.run(addElements, { pageId, elements: [star, poly] });
    const get = (id: string) =>
      store.project.pages[pageId]!.elements.find((e) => e.id === id) as ShapeElement;
    return { store, pageId, star, poly, get };
  }

  it('styles shapes: gradients, shadows, knockout and burst spikes', () => {
    const { store, pageId, star, get } = setup();
    store.run(updateShapes, {
      pageId,
      ids: [star.id],
      patch: {
        fill: { type: 'gradient', ...createGradient('#ff0000', '#0000ff', { angle: 45 }) },
        shadow: { color: '#000000', opacity: 0.5, blur: 2, offsetX: 1, offsetY: 1 },
        knockout: true,
        blendMode: 'multiply',
        burst: { points: 20 },
        stroke: { width: 1 },
      },
    });
    const s = get(star.id);
    expect(s.fill.type).toBe('gradient');
    expect(s.shadow?.blur).toBe(2);
    expect(s.knockout).toBe(true);
    expect(s.blendMode).toBe('multiply');
    expect(s.burst).toEqual({ points: 20, innerRadius: 0.5, jitter: 0.2 });
    expect(s.stroke.width).toBe(1);
    expect(s.stroke.color).toBe(star.stroke.color);
  });

  it('only polygons and paths take new points; only bursts take spikes', () => {
    const { store, pageId, star, poly, get } = setup();
    const geometry = {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      curves: [],
    };
    store.run(setShapeGeometry, { pageId, id: poly.id, ...geometry });
    expect(get(poly.id).width).toBe(10);
    expect(() => store.run(setShapeGeometry, { pageId, id: star.id, ...geometry })).toThrow(CommandError);
    expect(() =>
      store.run(updateShapes, { pageId, ids: [poly.id], patch: { burst: { points: 5 } } }),
    ).toThrow(CommandError);
    expect(() =>
      store.run(setShapeGeometry, {
        pageId,
        id: poly.id,
        ...geometry,
        curves: [{ in: null, out: null }],
      }),
    ).toThrow();
  });

  it('migrates schema 3 shapes, inside groups too', () => {
    const project = createProject({ name: 'Old' });
    const pageId = orderedPageIds(project)[0]!;
    const shape = createShapeElement({ x: 0, y: 0, width: 10, height: 10 });
    const old = JSON.parse(JSON.stringify(shape));
    for (const k of ['curves', 'closed', 'blendMode', 'shadow', 'knockout']) delete old[k];
    const doc = JSON.parse(JSON.stringify({ ...project, schemaVersion: 3 }));
    doc.pages[pageId].elements = [
      old,
      { ...old, id: 'el_g', type: 'group', name: 'G', children: [{ ...old, id: 'el_child' }] },
    ];
    for (const k of ['shape', 'points', 'fill', 'stroke', 'cornerRadius', 'actsAsPanel'])
      delete doc.pages[pageId].elements[1][k];
    const loaded = loadProject(doc);
    const [top, group] = loaded.pages[pageId]!.elements;
    expect(top).toMatchObject({
      curves: [],
      closed: true,
      blendMode: 'normal',
      shadow: null,
      knockout: false,
    });
    expect(group?.type === 'group' && group.children[0]).toMatchObject({ knockout: false });
  });
});
