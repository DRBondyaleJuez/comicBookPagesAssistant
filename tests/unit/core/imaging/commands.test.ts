import { describe, expect, it } from 'vitest';
import { imageTargetFill, imageTargetFrame } from '@core/assets';
import {
  CommandError,
  DocumentStore,
  addAssets,
  addElements,
  setImageAdjustments,
  setImageFill,
  setPanelImage,
} from '@core/commands';
import { createAdjustment } from '@core/imaging';
import {
  createImageElement,
  createImageFill,
  createProject,
  newId,
  orderedPageIds,
  type AssetRef,
  type ImageElement,
} from '@core/model';

function setup() {
  const project = createProject({ name: 'Adjust' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  const asset: AssetRef = {
    id: newId('asset'),
    hash: 'd'.repeat(64),
    name: 'Art',
    mime: 'image/png',
    bytes: 1000,
    width: 400,
    height: 300,
    hasAlpha: false,
    createdAt: new Date().toISOString(),
  };
  store.run(addAssets, { assets: [asset] });
  const panelId = store.project.pages[pageId]!.layout.panels[0]!.id;
  return { store, pageId, asset, panelId };
}

describe('image adjustments', () => {
  it('stores a stack on a panel image without touching the asset, as one undo step', () => {
    const { store, pageId, asset, panelId } = setup();
    store.run(setPanelImage, { pageId, panelId, image: createImageFill(asset.id) });
    const stack = [createAdjustment('contrast', { amount: 30 }), createAdjustment('grayscale')];
    store.run(setImageAdjustments, {
      pageId,
      target: { kind: 'panel', id: panelId },
      adjustments: stack,
      merge: 'drag',
    });
    store.run(setImageAdjustments, {
      pageId,
      target: { kind: 'panel', id: panelId },
      adjustments: [{ ...stack[0]!, params: { amount: 40 } }, stack[1]!],
      merge: 'drag',
    });
    const fill = imageTargetFill(store.project, pageId, { kind: 'panel', id: panelId });
    expect(fill?.type === 'image' && fill.image.adjustments.map((a) => a.params.amount)).toEqual([
      40,
      undefined,
    ]);
    expect(store.project.assets[asset.id]).toEqual(asset);
    store.undo();
    const undone = imageTargetFill(store.project, pageId, { kind: 'panel', id: panelId });
    expect(undone?.type === 'image' && undone.image.adjustments).toEqual([]);
  });

  it('adjusts floating images through the image target, which cannot be cleared', () => {
    const { store, pageId, asset } = setup();
    const img = createImageElement({ x: 10, y: 20, width: 40, height: 30 }, asset);
    store.run(addElements, { pageId, elements: [img] });
    const target = { kind: 'image' as const, id: img.id };
    store.run(setImageAdjustments, { pageId, target, adjustments: [createAdjustment('invert')] });
    const e = store.project.pages[pageId]!.elements[0] as ImageElement;
    expect(e.image.adjustments.map((a) => a.type)).toEqual(['invert']);
    expect(imageTargetFrame(store.project, pageId, target)?.frame).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 30,
    });
    expect(() => store.run(setImageFill, { pageId, target, image: null })).toThrow(CommandError);
  });

  it('rejects out-of-range parameters and targets without an image', () => {
    const { store, pageId, asset, panelId } = setup();
    const target = { kind: 'panel' as const, id: panelId };
    expect(() =>
      store.run(setImageAdjustments, { pageId, target, adjustments: [createAdjustment('invert')] }),
    ).toThrow(CommandError);
    store.run(setPanelImage, { pageId, panelId, image: createImageFill(asset.id) });
    expect(() =>
      store.run(setImageAdjustments, {
        pageId,
        target,
        adjustments: [createAdjustment('posterize', { levels: 99 })],
      }),
    ).toThrow(/Levels/);
  });
});
