import { describe, expect, it } from 'vitest';
import {
  DocumentStore,
  addElements,
  alignElements,
  createGroup,
  dissolveGroup,
  distributeElements,
  transformElements,
} from '@core/commands';
import { alignDeltas, distributeDeltas, elementBounds, rotatePoint } from '@core/geometry';
import {
  ProjectSchema,
  createGroupElement,
  createProject,
  createShapeElement,
  liveArea,
  orderedPageIds,
  type Element,
} from '@core/model';

function setup(elements: Element[]) {
  const project = createProject({ name: 'Groups' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  store.run(addElements, { pageId, elements });
  const list = () => store.project.pages[pageId]!.elements;
  const byId = (id: string, from: readonly Element[] = list()): Element | undefined => {
    for (const e of from) {
      if (e.id === id) return e;
      if (e.type === 'group') {
        const found = byId(id, e.children);
        if (found) return found;
      }
    }
    return undefined;
  };
  return { store, pageId, list, byId };
}

const rect = (x: number, y: number, w = 10, h = 10, extra = {}) =>
  createShapeElement({ x, y, width: w, height: h }, 'rect', extra);

describe('group.create / group.dissolve', () => {
  it('groups siblings in place and keeps their stacking', () => {
    const a = rect(0, 0);
    const b = rect(20, 0);
    const c = rect(40, 0);
    const d = rect(60, 0);
    const { store, pageId, list } = setup([a, b, c, d]);
    const { id } = store.run(createGroup, { pageId, ids: [c.id, a.id] });
    expect(list().map((e) => e.id)).toEqual([b.id, id, d.id]);
    const g = list()[1]!;
    expect(g.type === 'group' && g.children.map((e) => e.id)).toEqual([a.id, c.id]);
    expect(g).toMatchObject({ x: 0, y: 0, width: 50, height: 10 });
    expect(ProjectSchema.safeParse(store.project).success).toBe(true);

    const { ids } = store.run(dissolveGroup, { pageId, ids: [id] });
    expect(ids).toEqual([a.id, c.id]);
    expect(list().map((e) => e.id)).toEqual([b.id, a.id, c.id, d.id]);
  });

  it('rejects elements from different parents', () => {
    const a = rect(0, 0);
    const b = rect(20, 0);
    const c = rect(40, 0);
    const { store, pageId } = setup([createGroupElement([a, b]), c]);
    expect(() => store.run(createGroup, { pageId, ids: [a.id, c.id] })).toThrow(/different groups/);
  });

  it('nests groups and scales nested children with the outer group', () => {
    const a = rect(0, 0);
    const b = rect(10, 10);
    const c = rect(30, 0);
    const { store, pageId, byId } = setup([a, b, c]);
    const inner = store.run(createGroup, { pageId, ids: [a.id, b.id] }).id;
    const outer = store.run(createGroup, { pageId, ids: [inner, c.id] }).id;
    expect(byId(outer)).toMatchObject({ x: 0, y: 0, width: 40, height: 20 });
    store.run(transformElements, { pageId, changes: [{ id: outer, width: 80, height: 40 }] });
    expect(byId(b.id)).toMatchObject({ x: 20, y: 20, width: 20, height: 20 });
    expect(byId(inner)).toMatchObject({ x: 0, y: 0, width: 40, height: 40 });
    expect(byId(c.id)).toMatchObject({ x: 60, y: 0, width: 20, height: 20 });
  });

  it('ungrouping a rotated group keeps children where they were drawn', () => {
    const a = rect(0, 0, 10, 10);
    const b = rect(30, 0, 10, 10, { opacity: 0.5 });
    const { store, pageId, byId } = setup([a, b]);
    const id = store.run(createGroup, { pageId, ids: [a.id, b.id] }).id;
    store.run(transformElements, { pageId, changes: [{ id, rotation: 90 }] });
    const g = byId(id)!;
    const center = { x: g.x + g.width / 2, y: g.y + g.height / 2 }; // (20, 5)
    const drawnB = rotatePoint({ x: 35, y: 5 }, center, 90);

    store.run(dissolveGroup, { pageId, ids: [id] });
    const nb = byId(b.id)!;
    expect(nb.x + nb.width / 2).toBeCloseTo(drawnB.x);
    expect(nb.y + nb.height / 2).toBeCloseTo(drawnB.y);
    expect(nb.rotation).toBe(90);
    expect(nb.opacity).toBe(0.5);
  });
});

describe('align and distribute', () => {
  it('computes deltas for each edge', () => {
    const boxes = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 20, y: 30, width: 20, height: 10 },
    ];
    const target = { x: 0, y: 0, width: 40, height: 40 };
    expect(alignDeltas(boxes, 'right', target)).toEqual([
      { x: 30, y: 0 },
      { x: 0, y: 0 },
    ]);
    expect(alignDeltas(boxes, 'vcenter', target)).toEqual([
      { x: 0, y: 15 },
      { x: 0, y: -15 },
    ]);
  });

  it('distributes spacing and centers', () => {
    const boxes = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 12, y: 0, width: 20, height: 10 },
      { x: 90, y: 0, width: 10, height: 10 },
    ];
    // Equal gaps: (100 - 40) / 2 = 30 → middle starts at 40.
    expect(distributeDeltas(boxes, 'horizontal', 'spacing')[1]).toEqual({ x: 28, y: 0 });
    // Equal centers: 5 .. 95 → middle center at 50.
    expect(distributeDeltas(boxes, 'horizontal', 'centers')[1]).toEqual({ x: 28, y: 0 });
    const area = { x: 0, y: 0, width: 200, height: 10 };
    expect(distributeDeltas(boxes, 'horizontal', 'spacing', area)[2]).toEqual({ x: 100, y: 0 });
  });

  it('aligns to the live area and to a key object, and distributes on the page', () => {
    const a = rect(30, 30);
    const b = rect(50, 60, 20, 20);
    const c = rect(90, 40);
    const { store, pageId, byId } = setup([a, b, c]);
    store.run(alignElements, { pageId, ids: [a.id, b.id, c.id], edge: 'left', to: 'live' });
    const live = liveArea(store.project.settings);
    expect(byId(a.id)!.x).toBeCloseTo(live.x);
    expect(byId(c.id)!.x).toBeCloseTo(live.x);

    store.run(alignElements, { pageId, ids: [a.id, c.id], edge: 'top', to: 'key', keyId: b.id });
    expect(byId(a.id)!.y).toBe(60);
    expect(byId(c.id)!.y).toBe(60);

    store.run(alignElements, { pageId, ids: [a.id, b.id, c.id], edge: 'top', to: 'selection' });
    store.run(distributeElements, {
      pageId,
      ids: [a.id, b.id, c.id],
      axis: 'horizontal',
      mode: 'spacing',
      to: 'page',
    });
    const xs = [a, b, c].map((e) => elementBounds(byId(e.id)!));
    expect(Math.min(...xs.map((r) => r.x))).toBeCloseTo(0);
    expect(() =>
      store.run(distributeElements, {
        pageId,
        ids: [a.id, b.id],
        axis: 'vertical',
        mode: 'spacing',
        to: 'selection',
      }),
    ).toThrow(/at least three/);
  });
});
