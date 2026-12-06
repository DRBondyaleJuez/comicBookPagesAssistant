import { describe, expect, it } from 'vitest';
import {
  assetUsage,
  downscaleSuggestion,
  dpiQuality,
  effectiveDpi,
  minEffectiveDpi,
  unusedAssetIds,
} from '@core/assets';
import {
  DocumentStore,
  addAssets,
  addElements,
  removeAssets,
  renameAsset,
  replaceAsset,
  updatePanels,
  updateShapes,
} from '@core/commands';
import { boundingBox } from '@core/geometry';
import { computePanels } from '@core/layout';
import {
  createGroupElement,
  createImageFill,
  createProject,
  createShapeElement,
  newId,
  orderedPageIds,
  type AssetRef,
  type ImageElement,
} from '@core/model';

function asset(overrides: Partial<AssetRef> = {}): AssetRef {
  return {
    id: newId('asset'),
    hash: 'a'.repeat(64),
    name: 'Art',
    mime: 'image/png',
    bytes: 4_000_000,
    width: 3000,
    height: 2000,
    hasAlpha: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function imageElement(assetId: AssetRef['id']): ImageElement {
  const base = createShapeElement({ x: 10, y: 10, width: 50, height: 50 });
  return {
    id: newId('element'),
    type: 'image',
    name: 'Image',
    x: 10,
    y: 10,
    width: 50,
    height: 50,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    zLayer: base.zLayer,
    image: createImageFill(assetId),
  };
}

function setup() {
  const project = createProject({ name: 'Assets' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  const panelId = project.pages[pageId]!.layout.panels[0]!.id;
  const a = asset();
  const b = asset({ hash: 'b'.repeat(64), name: 'Unused' });
  store.run(addAssets, { assets: [a, b] });
  return { store, pageId, panelId, a, b };
}

describe('asset usage', () => {
  it('counts panel, shape, image and background uses and finds the lowest DPI', () => {
    const { store, pageId, panelId, a, b } = setup();
    const shape = createShapeElement({ x: 0, y: 0, width: 20, height: 20 });
    const img = imageElement(a.id);
    store.run(addElements, { pageId, elements: [shape, createGroupElement([img])] });
    store.run(updateShapes, {
      pageId,
      ids: [shape.id],
      patch: { fill: { type: 'image', image: createImageFill(a.id) } },
    });
    store.run(updatePanels, {
      pageId,
      panelIds: [panelId],
      patch: { fill: { type: 'image', image: createImageFill(a.id, { scale: 2 }) } },
    });
    const usage = assetUsage(store.project);
    expect(
      usage
        .get(a.id)!
        .map((u) => u.kind)
        .sort(),
    ).toEqual(['image', 'panel', 'shape']);
    expect(usage.has(b.id)).toBe(false);
    expect(unusedAssetIds(store.project)).toEqual([b.id]);

    // The panel is the biggest frame, zoomed in 2×: it sets the lowest DPI.
    const panel = computePanels(store.project.pages[pageId]!.layout, store.project.settings)[0]!;
    const box = boundingBox(panel.polygon);
    const mmPerPx = Math.max(box.width / a.width, box.height / a.height) * 2;
    expect(minEffectiveDpi(a, usage.get(a.id)!)).toBeCloseTo(25.4 / mmPerPx, 6);
    expect(minEffectiveDpi(a, [])).toBeNull();
  });

  it('computes effective DPI from cover scale and zoom', () => {
    // 2000 px across 100 mm frame (cover on width): 508 DPI; zoomed 2× halves it.
    const image = { width: 2000, height: 1000 };
    const frame = { width: 100, height: 40 };
    expect(effectiveDpi(image, { frame, scale: 1 })).toBeCloseTo(508, 6);
    expect(effectiveDpi(image, { frame, scale: 2 })).toBeCloseTo(254, 6);
    expect(dpiQuality(100, { dpi: 300 })).toBe('low');
    expect(dpiQuality(200, { dpi: 300 })).toBe('fair');
    expect(dpiQuality(300, { dpi: 300 })).toBe('good');
  });

  it('suggests downscaling only for much larger images, keeping enough for every use', () => {
    const settings = { dpi: 300, width: 100, height: 150, bleed: 0 };
    // The page needs about 1181 × 1772 px at 300 DPI.
    expect(downscaleSuggestion({ width: 1500, height: 2000, bytes: 1e6 }, settings)).toBeNull();
    const big = { width: 6000, height: 9000, bytes: 40e6 };
    const s = downscaleSuggestion(big, settings)!;
    expect(s.height).toBe(1772);
    expect(s.width).toBe(1181);
    expect(s.saves).toBeGreaterThan(35e6);
    // A use zoomed into a small corner needs more pixels.
    const zoomed = downscaleSuggestion(big, settings, [
      {
        assetId: 'asset_x' as never,
        pageId: 'page_x' as never,
        kind: 'panel',
        targetId: 'x',
        frame: { width: 100, height: 150 },
        scale: 3,
      },
    ])!;
    expect(zoomed.width).toBe(3543);
    expect(
      downscaleSuggestion(big, settings, [
        {
          assetId: 'asset_x' as never,
          pageId: 'page_x' as never,
          kind: 'panel',
          targetId: 'x',
          frame: { width: 100, height: 150 },
          scale: 5,
        },
      ]),
    ).toBeNull();
  });
});

describe('asset commands', () => {
  it('renames and replaces assets in place', () => {
    const { store, a } = setup();
    store.run(renameAsset, { id: a.id, name: 'Hero' });
    expect(store.project.assets[a.id]!.name).toBe('Hero');
    store.run(replaceAsset, {
      id: a.id,
      reason: 'downscale',
      data: { hash: 'c'.repeat(64), mime: 'image/png', bytes: 1000, width: 300, height: 200, hasAlpha: true },
    });
    expect(store.project.assets[a.id]).toMatchObject({ name: 'Hero', width: 300, hasAlpha: true });
    expect(store.history.entries.at(-1)!.label).toBe('Downscale image');
    expect(() => store.run(addAssets, { assets: [a] })).toThrow();
  });

  it('deleting an asset clears its fills and removes its image elements', () => {
    const { store, pageId, panelId, a, b } = setup();
    const keep = createShapeElement({ x: 0, y: 0, width: 5, height: 5 });
    const img = imageElement(a.id);
    store.run(addElements, { pageId, elements: [createGroupElement([img]), keep] });
    store.run(updatePanels, {
      pageId,
      panelIds: [panelId],
      patch: { fill: { type: 'image', image: createImageFill(a.id) } },
    });
    store.run(removeAssets, { ids: [a.id] });
    const page = store.project.pages[pageId]!;
    expect(store.project.assets[a.id]).toBeUndefined();
    expect(store.project.assets[b.id]).toBeDefined();
    expect(page.layout.panels[0]!.fill.type).toBe('none');
    expect(page.elements.map((e) => e.id)).toEqual([keep.id]);
    store.undo();
    expect(store.project.assets[a.id]).toBeDefined();
    expect(store.project.pages[pageId]!.elements).toHaveLength(2);
  });
});
