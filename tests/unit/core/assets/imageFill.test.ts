import { describe, expect, it } from 'vitest';
import { imageTargetFill, imageTargetFrame } from '@core/assets';
import {
  DocumentStore,
  addAssets,
  addElements,
  removeAssets,
  setImageFill,
  setPanelImage,
  splitPanel,
  swapPanelImages,
  updateImageFill,
} from '@core/commands';
import {
  containImage,
  coverImage,
  placeImage,
  placementCorners,
  resetImage,
  scaleImageAround,
} from '@core/geometry';
import {
  bleedRect,
  createImageFill,
  createProject,
  createShapeElement,
  liveArea,
  newId,
  orderedPageIds,
  type AssetRef,
} from '@core/model';

const image = { width: 2000, height: 1000 };
const frame = { x: 10, y: 20, width: 100, height: 100 };

describe('image fill placement', () => {
  it('covers the frame, centered, and scales relative to cover', () => {
    const fill = createImageFill('asset_a' as never);
    const p = placeImage(fill, image, frame);
    // Cover on height: 100 mm tall, 200 mm wide, centered on the frame.
    expect(p).toMatchObject({ cx: 60, cy: 70, width: 200, height: 100 });
    const zoomed = placeImage({ ...fill, scale: 2, offsetX: 0.25 }, image, frame);
    expect(zoomed).toMatchObject({ cx: 85, cy: 70, width: 400, height: 200 });
    const contain = placeImage(containImage(fill, image, frame), image, frame);
    expect(contain.width).toBeCloseTo(100);
    expect(contain.height).toBeCloseTo(50);
    expect(coverImage({ ...fill, scale: 3, offsetY: 1 })).toMatchObject({ scale: 1, offsetY: 0 });
    expect(resetImage({ ...fill, rotation: 30, flipX: true })).toMatchObject({ rotation: 0, flipX: false });
  });

  it('zooms around a fixed point', () => {
    const fill = createImageFill('asset_a' as never);
    const pivot = { x: 30, y: 40 };
    const zoomed = scaleImageAround(fill, image, frame, 2, pivot);
    const before = placeImage(fill, image, frame);
    const after = placeImage(zoomed, image, frame);
    // The pivot sits at the same fraction of the image before and after.
    const fraction = (p: typeof before) => ({
      x: (pivot.x - (p.cx - p.width / 2)) / p.width,
      y: (pivot.y - (p.cy - p.height / 2)) / p.height,
    });
    expect(fraction(after).x).toBeCloseTo(fraction(before).x);
    expect(fraction(after).y).toBeCloseTo(fraction(before).y);
    expect(zoomed.scale).toBe(2);
    expect(scaleImageAround(fill, image, frame, 1000, pivot).scale).toBe(40);
  });

  it('rotates corners about the center', () => {
    const p = placeImage({ ...createImageFill('asset_a' as never), rotation: 90 }, image, frame);
    const [tl] = placementCorners(p);
    expect(tl!.x).toBeCloseTo(p.cx + p.height / 2);
    expect(tl!.y).toBeCloseTo(p.cy - p.width / 2);
  });
});

describe('image fill commands', () => {
  function setup() {
    const project = createProject({ name: 'Images' });
    const store = new DocumentStore(project);
    const pageId = orderedPageIds(project)[0]!;
    const asset: AssetRef = {
      id: newId('asset'),
      hash: 'd'.repeat(64),
      name: 'Art',
      mime: 'image/png',
      bytes: 10,
      width: 400,
      height: 300,
      hasAlpha: false,
      createdAt: new Date().toISOString(),
    };
    store.run(addAssets, { assets: [asset] });
    return { store, pageId, asset, panelId: project.pages[pageId]!.layout.panels[0]!.id };
  }

  it('places, adjusts and removes images in panels, shapes and the background', () => {
    const { store, pageId, asset, panelId } = setup();
    store.run(setPanelImage, { pageId, panelId, image: createImageFill(asset.id) });
    const target = { kind: 'panel' as const, id: panelId };
    expect(imageTargetFill(store.project, pageId, target)?.type).toBe('image');
    store.run(updateImageFill, { pageId, target, patch: { scale: 2, opacity: 0.5, blendMode: 'multiply' } });
    const fill = imageTargetFill(store.project, pageId, target);
    expect(fill?.type === 'image' && fill.image).toMatchObject({
      scale: 2,
      opacity: 0.5,
      blendMode: 'multiply',
    });

    const frameShape = createShapeElement({ x: 5, y: 5, width: 30, height: 20 }, 'ellipse', { rotation: 15 });
    store.run(addElements, { pageId, elements: [frameShape] });
    store.run(setImageFill, {
      pageId,
      target: { kind: 'shape', id: frameShape.id },
      image: createImageFill(asset.id),
    });
    expect(imageTargetFrame(store.project, pageId, { kind: 'shape', id: frameShape.id })).toEqual({
      frame: { x: 5, y: 5, width: 30, height: 20 },
      rotation: 15,
    });

    store.run(setImageFill, { pageId, target: { kind: 'background' }, image: createImageFill(asset.id) });
    expect(imageTargetFrame(store.project, pageId, { kind: 'background' })!.frame).toEqual(
      bleedRect(store.project.settings),
    );
    store.run(setImageFill, { pageId, target: { kind: 'background' }, image: null });
    expect(store.project.pages[pageId]!.background).toEqual({ type: 'color', color: '#ffffff' });

    // Removing the asset clears every fill that used it.
    store.run(removeAssets, { ids: [asset.id] });
    expect(imageTargetFill(store.project, pageId, target)).toEqual({ type: 'none' });
    expect(imageTargetFill(store.project, pageId, { kind: 'shape', id: frameShape.id })).toEqual({
      type: 'none',
    });
  });

  it('refuses unknown assets and adjusting a target without an image', () => {
    const { store, pageId, panelId } = setup();
    expect(() =>
      store.run(setPanelImage, { pageId, panelId, image: createImageFill(newId('asset')) }),
    ).toThrow();
    expect(() =>
      store.run(updateImageFill, { pageId, target: { kind: 'panel', id: panelId }, patch: { scale: 2 } }),
    ).toThrow();
  });

  it('merges a crop session into one undo step and swaps panel images', () => {
    const { store, pageId, asset, panelId } = setup();
    store.run(setPanelImage, { pageId, panelId, image: createImageFill(asset.id) });
    const target = { kind: 'panel' as const, id: panelId };
    const steps = store.history.entries.length;
    for (let i = 1; i <= 3; i++)
      store.run(updateImageFill, { pageId, target, patch: { offsetX: i / 10 }, merge: 'crop-1' });
    expect(store.history.entries.length).toBe(steps + 1);

    const live = liveArea(store.project.settings);
    store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 1, y: 0 },
    });
    const [a, b] = store.project.pages[pageId]!.layout.panels;
    const imageOf = (id: string) =>
      store.project.pages[pageId]!.layout.panels.find((p) => p.id === id)!.fill.type;
    const [filled, empty] = imageOf(a!.id) === 'image' ? [a!, b!] : [b!, a!];
    store.run(swapPanelImages, { pageId, a: filled.id, b: empty.id });
    expect(imageOf(filled.id)).toBe('none');
    expect(imageOf(empty.id)).toBe('image');
    expect(() => store.run(swapPanelImages, { pageId, a: filled.id, b: filled.id })).toThrow();
  });
});
