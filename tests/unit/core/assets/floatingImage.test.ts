import { describe, expect, it } from 'vitest';
import { breakOutCandidates } from '@core/assets';
import {
  CommandError,
  DocumentStore,
  addAssets,
  addElements,
  breakOutOfPanel,
  splitPanel,
  updateImageElements,
} from '@core/commands';
import {
  boundingBox,
  breakOutMask,
  fillForPlacement,
  floatingImagePlacement,
  floatingImageSize,
  fromElementUnit,
  maskRegions,
  placeImage,
  signedArea,
  toElementUnit,
} from '@core/geometry';
import { computePanels } from '@core/layout';
import {
  createImageElement,
  createProject,
  createShapeElement,
  liveArea,
  loadProject,
  newId,
  orderedPageIds,
  type AssetRef,
  type ImageElement,
} from '@core/model';

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);
const lastLabel = (store: DocumentStore) => {
  const { entries, index } = store.history;
  return entries[index - 1]?.label;
};

function asset(overrides: Partial<AssetRef> = {}): AssetRef {
  return {
    id: newId('asset'),
    hash: 'c'.repeat(64),
    name: 'Hero',
    mime: 'image/png',
    bytes: 1_000_000,
    width: 900,
    height: 1200,
    hasAlpha: true,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function setup() {
  const project = createProject({ name: 'Floating' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  const a = asset();
  store.run(addAssets, { assets: [a] });
  const page = () => store.project.pages[pageId]!;
  const panels = () => computePanels(page().layout, store.project.settings);
  return { store, pageId, a, page, panels };
}

describe('floating image geometry', () => {
  it('starts at natural size, scaled down to fit half the page', () => {
    const small = floatingImageSize({ width: 900, height: 1200 }, 300, { width: 100, height: 130 });
    close(small.width, 76.2);
    close(small.height, 101.6);
    const big = floatingImageSize({ width: 6000, height: 3000 }, 300, { width: 100, height: 130 });
    close(big.width, 100);
    close(big.height, 50);
  });

  it('converts between page points and normalized box points, rotation included', () => {
    const box = { x: 10, y: 20, width: 40, height: 80, rotation: 30 };
    const p = { x: 17, y: 95 };
    const q = toElementUnit(box, p);
    const back = fromElementUnit(box, q);
    close(back.x, p.x);
    close(back.y, p.y);
    const center = fromElementUnit(box, { x: 0.5, y: 0.5 });
    close(center.x, 30);
    close(center.y, 60);
  });

  it('finds the fill that shows an image exactly where a floating image shows it', () => {
    const image = { width: 900, height: 1200 };
    const e: ImageElement = {
      ...createImageElement({ x: 30, y: 40, width: 60, height: 80 }, { id: 'ast_x' as never, name: 'X' }),
      rotation: 20,
    };
    e.image = { ...e.image, flipX: true, scale: 1.2, offsetX: 0.1 };
    const placement = floatingImagePlacement(e, image);
    for (const [frame, rotation] of [
      [{ x: 0, y: 0, width: 100, height: 70 }, 0],
      [{ x: 20, y: 30, width: 50, height: 120 }, -35],
    ] as const) {
      const fill = { ...e.image, ...fillForPlacement(image, frame, placement, rotation) };
      const p = placeImage(fill, image, frame);
      // placeImage works in the frame's unrotated space; rotate back onto the page.
      const fc = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
      const a = (rotation * Math.PI) / 180;
      const dx = p.cx - fc.x;
      const dy = p.cy - fc.y;
      close(fc.x + dx * Math.cos(a) - dy * Math.sin(a), placement.cx);
      close(fc.y + dx * Math.sin(a) + dy * Math.cos(a), placement.cy);
      close(p.width, placement.width);
      close(p.height, placement.height);
      close(((p.rotation + rotation + 540) % 360) - 180, ((placement.rotation + 540) % 360) - 180);
      expect(p.flipX).toBe(true);
    }
  });

  it('puts the break-out line where the panel edge crosses the image center', () => {
    const box = { x: 0, y: 0, width: 100, height: 100, rotation: 0 };
    // A panel whose top edge slants from y=60 on the left to y=20 on the right.
    const panel = [
      { x: -20, y: 60 },
      { x: 120, y: 20 },
      { x: 120, y: 90 },
      { x: -20, y: 90 },
    ];
    const above = breakOutMask(box, panel, 'above');
    close(above.line, 0.4);
    expect(above.keep).toHaveLength(4);
    const below = breakOutMask(box, panel, 'below');
    close(below.line, 0.9);
  });

  it('builds same-direction regions for a nonzero clip', () => {
    const box = { x: 0, y: 0, width: 100, height: 100 };
    const keep = [
      { x: 0.1, y: 0.4 },
      { x: 0.1, y: 0.9 },
      { x: 0.9, y: 0.9 },
      { x: 0.9, y: 0.4 },
    ];
    const regions = maskRegions(box, { keep, line: 0.4, side: 'above' });
    expect(regions).toHaveLength(2);
    expect(Math.sign(signedArea(regions[0]!))).toBe(Math.sign(signedArea(regions[1]!)));
    // The half-plane ends at the line and reaches past the box.
    expect(Math.max(...regions[1]!.map((p) => p.y))).toBe(40);
    expect(Math.min(...regions[1]!.map((p) => p.y))).toBeLessThan(0);
  });
});

describe('floating image commands', () => {
  it('flips, blends, locks and unmasks images in one step each', () => {
    const { store, pageId, a, page } = setup();
    const img = createImageElement({ x: 10, y: 10, width: 30, height: 40 }, a);
    store.run(addElements, { pageId, elements: [img] });
    store.run(updateImageElements, {
      pageId,
      ids: [img.id],
      patch: { flipX: true, blendMode: 'multiply', lockAspect: false },
    });
    const e = page().elements[0] as ImageElement;
    expect(e.image.flipX).toBe(true);
    expect(e.image.blendMode).toBe('multiply');
    expect(e.lockAspect).toBe(false);
    expect(lastLabel(store)).toBe('Flip image');

    const shape = createShapeElement({ x: 0, y: 0, width: 5, height: 5 });
    store.run(addElements, { pageId, elements: [shape] });
    expect(() => store.run(updateImageElements, { pageId, ids: [shape.id], patch: { flipY: true } })).toThrow(
      CommandError,
    );
  });

  it('breaks an image out of a panel: the panel gets the image lined up, the copy gets a mask', () => {
    const { store, pageId, a, page, panels } = setup();
    const live = liveArea(store.project.settings);
    // Split the page into a top and a bottom panel.
    store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 1, y: 0 },
    });
    const bottom = panels().reduce((best, p) =>
      boundingBox(p.polygon).y > boundingBox(best.polygon).y ? p : best,
    );
    const frame = boundingBox(bottom.polygon);
    // The image straddles the bottom panel's top edge.
    const img = createImageElement({ x: frame.x + 20, y: frame.y - 30, width: 60, height: 80 }, a);
    store.run(addElements, { pageId, elements: [img] });

    const candidates = breakOutCandidates(store.project, pageId, img);
    expect(candidates[0]!.id).toBe(bottom.id);

    store.run(breakOutOfPanel, { pageId, elementId: img.id, panelId: bottom.id });
    const filled = page().layout.panels.find((p) => p.id === bottom.id)!;
    expect(filled.fill.type).toBe('image');
    if (filled.fill.type !== 'image') return;
    const inPanel = placeImage(filled.fill.image, a, frame);
    const floating = floatingImagePlacement(page().elements[0] as ImageElement, a);
    close(inPanel.cx, floating.cx);
    close(inPanel.cy, floating.cy);
    close(inPanel.width, floating.width);

    const e = page().elements[0] as ImageElement;
    expect(e.zLayer).toBe('above');
    expect(e.mask?.side).toBe('above');
    // The line is the panel's top edge: 30 mm into the 80 mm tall image.
    expect(e.mask!.line).toBeCloseTo(30 / 80, 6);
    expect(lastLabel(store)).toBe('Break out of panel');

    store.undo();
    expect(page().layout.panels.find((p) => p.id === bottom.id)!.fill.type).toBe('none');
    expect((page().elements[0] as ImageElement).mask).toBeNull();
  });

  it('refuses to break out something that is not an image, or into a missing panel', () => {
    const { store, pageId, a, page } = setup();
    const img = createImageElement({ x: 10, y: 10, width: 30, height: 40 }, a);
    const shape = createShapeElement({ x: 0, y: 0, width: 5, height: 5 });
    store.run(addElements, { pageId, elements: [img, shape] });
    const panelId = page().layout.panels[0]!.id;
    expect(() => store.run(breakOutOfPanel, { pageId, elementId: shape.id, panelId })).toThrow(CommandError);
    expect(() =>
      store.run(breakOutOfPanel, { pageId, elementId: img.id, panelId: 'pnl_missing' as never }),
    ).toThrow(CommandError);
  });
});

describe('floating image migration', () => {
  it('gives schema 4 images an aspect lock and no mask', () => {
    const { store, pageId, a } = setup();
    const img = createImageElement({ x: 10, y: 10, width: 30, height: 40 }, a);
    store.run(addElements, { pageId, elements: [img] });
    const v4 = JSON.parse(JSON.stringify({ ...store.project, schemaVersion: 4 }));
    const raw = v4.pages[pageId].elements[0];
    delete raw.lockAspect;
    delete raw.mask;
    const loaded = loadProject(v4);
    const e = loaded.pages[pageId]!.elements[0] as ImageElement;
    expect(e.lockAspect).toBe(true);
    expect(e.mask).toBeNull();
  });
});
