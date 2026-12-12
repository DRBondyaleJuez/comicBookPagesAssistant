import { describe, expect, it } from 'vitest';
import { DocumentStore, addAssets, addElements, updateImageFill } from '@core/commands';
import {
  FADE_PRESETS,
  createFade,
  fadeGradient,
  gradientOffsetAt,
  imageAlphaAt,
  reverseStops,
  sampleFade,
} from '@core/fill';
import {
  ImageFadeSchema,
  clonePageWithNewIds,
  createImageFill,
  createProject,
  createShapeElement,
  loadProject,
  newId,
  orderedPageIds,
  type ShapeElement,
} from '@core/model';

const frame = { x: 10, y: 20, width: 100, height: 50 };

describe('fade stops', () => {
  it('interpolates alpha and holds the ends', () => {
    const { stops } = createFade({
      stops: [
        { offset: 0.2, alpha: 1 },
        { offset: 0.6, alpha: 0.5 },
        { offset: 1, alpha: 0 },
      ],
    });
    expect(sampleFade(stops, -1)).toBe(1);
    expect(sampleFade(stops, 0.4)).toBeCloseTo(0.75);
    expect(sampleFade(stops, 0.8)).toBeCloseTo(0.25);
    expect(sampleFade(stops, 2)).toBe(0);
    expect(reverseStops(stops).map((s) => s.alpha)).toEqual([0, 0.5, 1]);
  });

  it('accepts alpha from 0 to 1 only, and sorts offsets', () => {
    const parse = (alpha: number) =>
      ImageFadeSchema.safeParse(
        createFade({
          stops: [
            { offset: 1, alpha },
            { offset: 0, alpha: 0 },
          ],
        }),
      );
    expect(parse(1.1).success).toBe(false);
    expect(parse(-0.1).success).toBe(false);
    expect(parse(1).data!.stops.map((s) => s.offset)).toEqual([0, 1]);
    for (const p of FADE_PRESETS) expect(ImageFadeSchema.parse(p.fade)).toEqual(p.fade);
  });

  it('draws as a black mask with the same alpha', () => {
    expect(fadeGradient(createFade()).stops).toEqual([
      { offset: 0, color: '#000000' },
      { offset: 1, color: '#00000000' },
    ]);
  });
});

describe('alpha across the frame', () => {
  it('measures along linear and radial gradients', () => {
    expect(gradientOffsetAt(createFade(), frame, { x: 10, y: 20 })).toBeCloseTo(0);
    expect(gradientOffsetAt(createFade(), frame, { x: 90, y: 45 })).toBeCloseTo(0.5);
    const radial = createFade({ kind: 'radial' });
    expect(gradientOffsetAt(radial, frame, { x: 60, y: 45 })).toBe(0);
    expect(gradientOffsetAt(radial, frame, { x: 110, y: 70 })).toBeCloseTo(1);
  });

  it('multiplies the flat opacity with the fade', () => {
    const middle = { x: 60, y: 45 };
    expect(imageAlphaAt({ opacity: 0.6 }, frame, middle)).toBe(0.6);
    expect(imageAlphaAt({ opacity: 0.6, fade: createFade() }, frame, middle)).toBeCloseTo(0.3);
    expect(imageAlphaAt({ opacity: 0.6, fade: createFade() }, frame, { x: 60, y: 70 })).toBeCloseTo(0);
  });
});

describe('image.updateFill with a fade', () => {
  it('sets, keeps and removes it without touching the asset', () => {
    const store = new DocumentStore(createProject({ name: 'Fade' }));
    const pageId = orderedPageIds(store.project)[0]!;
    const asset = {
      id: newId('asset'),
      hash: 'a'.repeat(64),
      name: 'photo',
      mime: 'image/png',
      bytes: 10,
      width: 10,
      height: 10,
      hasAlpha: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const e = createShapeElement(frame, 'rect', {
      fill: { type: 'image', image: createImageFill(asset.id) },
    });
    store.run(addAssets, { assets: [asset] });
    store.run(addElements, { pageId, elements: [e] });
    const image = () => {
      const { fill } = store.project.pages[pageId]!.elements[0] as ShapeElement;
      return fill.type === 'image' ? fill.image : null;
    };
    const target = { kind: 'shape' as const, id: e.id };
    store.run(updateImageFill, { pageId, target, patch: { fade: createFade() } });
    expect(image()!.fade).toEqual(createFade());
    expect(store.project.assets[asset.id]).toEqual(asset);

    // Reframing, copying the page and saving keep the fade.
    store.run(updateImageFill, { pageId, target, patch: { scale: 2 } });
    expect(image()!.fade).toEqual(createFade());
    const copy = clonePageWithNewIds(store.project.pages[pageId]!).elements[0] as ShapeElement;
    expect(copy.fill).toEqual({ type: 'image', image: image() });
    expect(loadProject(JSON.parse(JSON.stringify(store.project)))).toEqual(store.project);

    store.run(updateImageFill, { pageId, target, patch: { fade: null } });
    expect('fade' in image()!).toBe(false);
    store.undo();
    expect(image()!.fade).toEqual(createFade());
  });
});
