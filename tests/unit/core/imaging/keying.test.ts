import { describe, expect, it } from 'vitest';
import {
  adjustmentIssue,
  applyAdjustments,
  colorKeys,
  createAdjustment,
  isNoop,
  keyMasks,
  morphAlpha,
  oklabToRgb,
  prepareKeys,
  rgbToOklab,
  type PixelImage,
} from '@core/imaging';

type Px = [number, number, number, number];

const G: Px = [20, 200, 40, 255]; // green screen
const R: Px = [200, 30, 30, 255]; // subject

function image(pixels: Px[], width = pixels.length): PixelImage {
  return { width, height: pixels.length / width, data: Uint8ClampedArray.from(pixels.flat()) };
}
const alpha = (img: PixelImage) =>
  Array.from({ length: img.width * img.height }, (_, i) => img.data[i * 4 + 3]);
const key = (params: Record<string, unknown>, pixels: Px[], width?: number) =>
  applyAdjustments(image(pixels, width), [createAdjustment('colorToTransparent', params as never)]);

describe('OKLab', () => {
  it('round-trips sRGB colors', () => {
    for (const c of [
      [0, 0, 0],
      [1, 1, 1],
      [0.8, 0.1, 0.3],
      [0.2, 0.7, 0.9],
    ] as const) {
      const back = oklabToRgb(rgbToOklab([...c]));
      for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(c[i]!, 4);
    }
    expect(rgbToOklab([1, 1, 1])[0]).toBeCloseTo(1, 4);
  });
});

describe('color keys', () => {
  it('validates and normalizes keys', () => {
    const ok = createAdjustment('colorToTransparent', {
      keys: [{ color: '#00FF00', tolerance: 20, softness: 5, mode: 'contiguous', seeds: [0.5, 0.5] }],
    });
    expect(adjustmentIssue(ok)).toBeNull();
    expect(colorKeys(ok)).toEqual([
      { color: '#00ff00', tolerance: 20, softness: 5, mode: 'contiguous', seeds: [0.5, 0.5] },
    ]);
    const bad = (keys: unknown) =>
      adjustmentIssue(createAdjustment('colorToTransparent', { keys: keys as never }));
    expect(bad([{ color: 'green' }])).toMatch(/#rrggbb/);
    expect(bad([{ color: '#00ff00', tolerance: 120 }])).toMatch(/tolerance/);
    expect(bad([{ color: '#00ff00', seeds: [0.5] }])).toMatch(/seeds/);
    expect(bad(Array.from({ length: 5 }, () => ({ color: '#000000' })))).toMatch(/at most 4/);
  });

  it('is a no-op without keys or with only unseeded contiguous keys', () => {
    expect(isNoop(createAdjustment('colorToTransparent'))).toBe(true);
    expect(
      isNoop(createAdjustment('colorToTransparent', { keys: [{ color: '#00ff00', mode: 'contiguous' }] })),
    ).toBe(true);
    expect(isNoop(createAdjustment('colorToTransparent', { keys: [{ color: '#00ff00' }] }))).toBe(false);
  });

  it('keys out matching colors globally and keeps the rest', () => {
    const out = key({ keys: [{ color: '#14c828', tolerance: 10, softness: 0 }] }, [G, R, G]);
    expect(alpha(out)).toEqual([0, 255, 0]);
  });

  it('fades over the softness band', () => {
    const near: Px = [60, 190, 60, 255];
    const hard = key({ keys: [{ color: '#14c828', tolerance: 5, softness: 0 }] }, [near]);
    const soft = key({ keys: [{ color: '#14c828', tolerance: 5, softness: 60 }] }, [near]);
    expect(alpha(hard)[0]).toBe(255);
    expect(alpha(soft)[0]).toBeGreaterThan(0);
    expect(alpha(soft)[0]).toBeLessThan(255);
  });

  it('contiguous mode only clears regions connected to a seed', () => {
    // G G R G G: the seed is on the left, the subject splits the row.
    const row = [G, G, R, G, G];
    const k = { color: '#14c828', tolerance: 10, softness: 0, mode: 'contiguous', seeds: [0.1, 0.5] };
    expect(alpha(key({ keys: [k] }, row))).toEqual([0, 0, 255, 255, 255]);
    const masks = keyMasks(
      image(row),
      prepareKeys(colorKeys(createAdjustment('colorToTransparent', { keys: [k] }))),
    );
    expect(Array.from(masks)).toEqual([1, 1, 0, 0, 0]);
    // Global mode clears both sides.
    expect(alpha(key({ keys: [{ ...k, mode: 'global' }] }, row))).toEqual([0, 0, 255, 0, 0]);
  });

  it('despill removes the key color cast from kept pixels', () => {
    const spill: Px = [150, 170, 120, 255];
    const k = [{ color: '#14c828', tolerance: 5, softness: 0 }];
    const plain = key({ keys: k }, [spill]);
    const fixed = key({ keys: k, despill: 100 }, [spill]);
    expect(fixed.data[3]).toBe(255);
    // Less green relative to red after despill.
    expect(fixed.data[1]! - fixed.data[0]!).toBeLessThan(plain.data[1]! - plain.data[0]!);
  });

  it('chokes and expands the alpha', () => {
    const img = image([
      [0, 0, 0, 0],
      [9, 9, 9, 255],
      [9, 9, 9, 255],
      [9, 9, 9, 255],
      [0, 0, 0, 0],
    ]);
    expect(alpha(morphAlpha(img, 1, true))).toEqual([0, 0, 255, 0, 0]);
    const grown = morphAlpha(img, 1, false);
    expect(alpha(grown)).toEqual([255, 255, 255, 255, 255]);
    // Expanded pixels take the color of their opaque neighbour.
    expect(Array.from(grown.data.slice(0, 3))).toEqual([9, 9, 9]);
  });
});
