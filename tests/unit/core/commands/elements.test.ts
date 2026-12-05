import { describe, expect, it } from 'vitest';
import {
  DocumentStore,
  addElements,
  duplicateElements,
  moveElements,
  removeElements,
  reorderElements,
  setElementLayer,
  transformElements,
  updateElement,
} from '@core/commands';
import {
  ProjectSchema,
  createBalloonElement,
  createProject,
  createShapeElement,
  createTextElement,
  orderedPageIds,
} from '@core/model';

function setup() {
  const project = createProject({ name: 'Elements' });
  const store = new DocumentStore(project, { mergeWindowMs: 1000 });
  const pageId = orderedPageIds(project)[0]!;
  const a = createShapeElement({ x: 10, y: 10, width: 20, height: 20 });
  const b = createTextElement({ x: 40, y: 10, width: 30, height: 10 }, 'Hi');
  const c = createBalloonElement({ x: 80, y: 10, width: 30, height: 20 }, 'Hey');
  const d = createShapeElement({ x: 0, y: 0, width: 5, height: 5 }, 'ellipse', { zLayer: 'below' });
  store.run(addElements, { pageId, elements: [a, b, c, d] });
  const order = () => store.project.pages[pageId]!.elements.map((e) => e.id);
  return { store, pageId, a, b, c, d, order };
}

describe('element commands', () => {
  it('adds valid elements and rejects duplicate ids', () => {
    const { store, pageId, a } = setup();
    expect(ProjectSchema.safeParse(store.project).success).toBe(true);
    expect(() => store.run(addElements, { pageId, elements: [a] })).toThrow(/already exists/);
  });

  it('moves with tails and merges nudges into one undo step', () => {
    const { store, pageId, c } = setup();
    store.run(moveElements, { pageId, ids: [c.id], dx: 1, dy: 0, merge: 'nudge' });
    store.run(moveElements, { pageId, ids: [c.id], dx: 1, dy: 0, merge: 'nudge' });
    const moved = store.project.pages[pageId]!.elements.find((e) => e.id === c.id)!;
    expect(moved.x).toBe(82);
    expect(moved.type === 'balloon' && moved.tails[0]!.tip.x).toBeCloseTo(c.tails[0]!.tip.x + 2);
    store.undo();
    expect(store.project.pages[pageId]!.elements.find((e) => e.id === c.id)!.x).toBe(80);
  });

  it('transforms boxes and rotation', () => {
    const { store, pageId, a } = setup();
    store.run(transformElements, { pageId, changes: [{ id: a.id, width: 50, rotation: 370 }] });
    expect(store.project.pages[pageId]!.elements[0]).toMatchObject({ width: 50, rotation: 10 });
  });

  it('reorders within the element layer', () => {
    const { store, pageId, a, b, c, d, order } = setup();
    store.run(reorderElements, { pageId, ids: [a.id], to: 'forward' });
    expect(order()).toEqual([b.id, a.id, c.id, d.id]);
    store.run(reorderElements, { pageId, ids: [c.id], to: 'back' });
    expect(order()).toEqual([c.id, b.id, a.id, d.id]);
    store.run(reorderElements, { pageId, ids: [c.id], to: 'front' });
    expect(order()).toEqual([b.id, a.id, c.id, d.id]);
    // The "below" element is alone in its layer.
    store.run(reorderElements, { pageId, ids: [d.id], to: 'back' });
    expect(order()).toEqual([b.id, a.id, c.id, d.id]);
  });

  it('switches layers and lands next to the panels', () => {
    const { store, pageId, a, d } = setup();
    store.run(setElementLayer, { pageId, ids: [a.id], zLayer: 'below' });
    const els = store.project.pages[pageId]!.elements;
    const below = els.filter((e) => e.zLayer === 'below').map((e) => e.id);
    expect(below).toEqual([d.id, a.id]);
  });

  it('duplicates with an offset, updates and removes', () => {
    const { store, pageId, a, b } = setup();
    const { ids } = store.run(duplicateElements, { pageId, ids: [a.id, b.id], offset: { x: 5, y: 5 } });
    const page = () => store.project.pages[pageId]!;
    expect(page().elements.find((e) => e.id === ids[0])).toMatchObject({ x: 15, y: 15 });
    store.run(updateElement, { pageId, ids, patch: { locked: true, name: 'Copy' } });
    expect(page().elements.find((e) => e.id === ids[1])).toMatchObject({ locked: true, name: 'Copy' });
    store.run(removeElements, { pageId, ids });
    expect(page().elements).toHaveLength(4);
    expect(ProjectSchema.safeParse(store.project).success).toBe(true);
  });
});
