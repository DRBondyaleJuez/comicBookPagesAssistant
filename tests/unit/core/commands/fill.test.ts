import { describe, expect, it } from 'vitest';
import {
  DocumentStore,
  addElements,
  addGradient,
  removeGradient,
  renameGradient,
  setFill,
} from '@core/commands';
import { createGradient } from '@core/fill';
import { FX_PRESETS } from '@core/fx';
import {
  createBalloonElement,
  createFxElement,
  createImageFill,
  createProject,
  createSfxElement,
  createShapeElement,
  createTextElement,
  newId,
  orderedPageIds,
  type Element,
  type Fill,
} from '@core/model';

const box = { x: 10, y: 10, width: 30, height: 20 };
const gradient: Fill = { type: 'gradient', ...createGradient('#ff0000', '#0000ff80') };

function setup() {
  let now = 0;
  const store = new DocumentStore(createProject({ name: 'Fill' }), { clock: () => now });
  const pageId = orderedPageIds(store.project)[0]!;
  const elements: Element[] = [
    createShapeElement(box, 'rect'),
    createTextElement(box, 'Hi'),
    createBalloonElement(box, 'Hi'),
    createSfxElement(box, 'BAM'),
  ];
  store.run(addElements, { pageId, elements });
  const page = () => store.project.pages[pageId]!;
  return { store, pageId, page, elements, tick: (ms: number) => (now += ms) };
}

describe('fill.set', () => {
  it('fills every kind of target in one undo step', () => {
    const { store, pageId, page, elements } = setup();
    const before = store.history.entries.length;
    store.run(setFill, {
      pageId,
      targets: [
        { kind: 'background' },
        { kind: 'panel', id: page().layout.panels[0]!.id },
        ...elements.map((e) => ({ kind: 'element' as const, id: e.id })),
      ],
      fill: gradient,
    });
    expect(page().background).toEqual(gradient);
    expect(page().layout.panels[0]!.fill).toEqual(gradient);
    for (const e of page().elements) expect('fill' in e && e.fill).toEqual(gradient);
    expect(store.history.entries.length).toBe(before + 1);
    store.undo();
    expect(page().background).toEqual({ type: 'color', color: '#ffffff' });
    expect(page().elements[1]).toMatchObject({ fill: { type: 'none' } });
  });

  it('keeps a whole drag in one step, however slow, and starts another for the next', () => {
    const { store, pageId, page, tick } = setup();
    const start = store.history.entries.length;
    const drag = (merge: string, angle: number) =>
      store.run(setFill, {
        pageId,
        targets: [{ kind: 'background' }],
        fill: { type: 'gradient', ...createGradient('#000000', '#ffffff', { angle }) },
        merge,
      });
    drag('drag:angle-1', 10);
    tick(5000);
    drag('drag:angle-1', 20);
    expect(store.history.entries.length).toBe(start + 1);
    drag('drag:angle-2', 30);
    expect(store.history.entries.length).toBe(start + 2);
    // Ordinary merge keys still stop merging after a pause.
    drag('angle', 40);
    tick(5000);
    drag('angle', 50);
    expect(store.history.entries.length).toBe(start + 4);
    store.undo();
    store.undo();
    store.undo();
    expect(page().background).toMatchObject({ angle: 20 });
  });

  it('refuses what a target cannot show', () => {
    const { store, pageId, page, elements } = setup();
    const set = (id: Element['id'], fill: Fill) => () =>
      store.run(setFill, { pageId, targets: [{ kind: 'element', id }], fill });
    expect(set(elements[3]!.id, { type: 'none' })).toThrow('SFX letters take a color or a gradient');
    expect(set(elements[0]!.id, { type: 'image', image: createImageFill(newId('asset')) })).toThrow(
      'does not exist',
    );
    const preset = FX_PRESETS.find((p) => p.type === 'element')!;
    const fx = createFxElement(box, (preset as Extract<typeof preset, { type: 'element' }>).effect);
    store.run(addElements, { pageId, elements: [fx] });
    expect(set(fx.id, gradient)).toThrow('has no background');
    expect(page().elements[0]).toMatchObject({ fill: elements[0]!.type === 'shape' && elements[0]!.fill });
  });
});

describe('saved gradients', () => {
  it('saves, renames and deletes by name', () => {
    const { store } = setup();
    const id = newId('gradient');
    const add = (gid: typeof id, name: string) =>
      store.run(addGradient, {
        gradient: { id: gid, name, gradient: createGradient('#000000', '#ffffff') },
      });
    expect(add(id, 'Dawn')).toEqual({ id });
    expect(() => add(newId('gradient'), 'dawn')).toThrow('already a gradient called');
    store.run(renameGradient, { id, name: 'Dusk' });
    expect(store.project.gradients.map((g) => g.name)).toEqual(['Dusk']);
    store.run(removeGradient, { id });
    expect(store.project.gradients).toEqual([]);
  });
});
