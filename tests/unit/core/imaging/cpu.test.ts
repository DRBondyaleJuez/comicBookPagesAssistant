import { describe, expect, it } from 'vitest';
import {
  ADJUSTMENT_DEFS,
  activeAdjustments,
  adjustmentIssue,
  adjustmentsKey,
  applyAdjustments,
  createAdjustment,
  rgb2hsv,
  type PixelImage,
} from '@core/imaging';
import type { AdjustmentType } from '@core/model';

type Px = [number, number, number, number];

function image(pixels: Px[], width = pixels.length): PixelImage {
  return { width, height: pixels.length / width, data: Uint8ClampedArray.from(pixels.flat()) };
}
const px = (img: PixelImage, i = 0): Px => Array.from(img.data.slice(i * 4, i * 4 + 4)) as Px;
const run = (pixels: Px[], type: AdjustmentType, params = {}, width?: number) =>
  applyAdjustments(image(pixels, width), [createAdjustment(type, params)]);

describe('adjustment definitions', () => {
  it('creates adjustments with defaults and validates parameters', () => {
    const a = createAdjustment('levels', { gamma: 2 });
    expect(a).toMatchObject({ type: 'levels', enabled: true, params: { black: 0, white: 255, gamma: 2 } });
    expect(a.id).toMatch(/^adj_/);
    expect(adjustmentIssue(a)).toBeNull();
    expect(adjustmentIssue(createAdjustment('blur', { radius: 500 }))).toMatch(/Radius/);
    expect(adjustmentIssue(createAdjustment('contrast', { amount: 'lots' }))).toMatch(/Amount/);
  });

  it('skips disabled and no-op steps, and keys a stack by what it does', () => {
    const on = createAdjustment('contrast', { amount: 20 });
    const off = { ...createAdjustment('invert'), enabled: false };
    const noop = createAdjustment('brightness');
    expect(activeAdjustments([on, off, noop])).toEqual([on]);
    const same = { ...on, id: 'adj_other' as typeof on.id };
    expect(adjustmentsKey([on, off])).toBe(adjustmentsKey([noop, same]));
    expect(adjustmentsKey([on])).not.toBe(adjustmentsKey([createAdjustment('contrast', { amount: 21 })]));
  });

  it('defines every 5.1 adjustment with sane ranges', () => {
    for (const def of Object.values(ADJUSTMENT_DEFS)) {
      for (const p of def!.params) {
        if (p.kind === 'number') {
          expect(p.min).toBeLessThan(p.max);
          expect(p.default).toBeGreaterThanOrEqual(p.min);
          expect(p.default).toBeLessThanOrEqual(p.max);
        }
      }
    }
  });
});

describe('CPU reference adjustments', () => {
  const gray: Px = [100, 100, 100, 255];

  it('brightness, contrast and exposure', () => {
    expect(px(run([gray], 'brightness', { amount: 50 }))).toEqual([164, 164, 164, 255]);
    expect(px(run([[10, 200, 90, 255]], 'contrast', { amount: -100 }))).toEqual([128, 128, 128, 255]);
    expect(px(run([[100, 140, 160, 255]], 'contrast', { amount: 50 }))[0]).toBeLessThan(100);
    // +1 EV doubles linear light: sRGB 128 -> about 176.
    expect(px(run([[128, 128, 128, 255]], 'exposure', { ev: 1 }))[0]).toBeCloseTo(176, -1);
  });

  it('saturation, vibrance and hue', () => {
    const [r, g, b] = px(run([[200, 100, 50, 255]], 'saturation', { amount: -100 }));
    expect(r).toBe(g);
    expect(g).toBe(b);
    expect(px(run([gray], 'vibrance', { amount: 100 }))).toEqual(gray);
    const muted = px(run([[150, 120, 110, 255]], 'vibrance', { amount: 100 }));
    expect(muted[0] - muted[2]).toBeGreaterThan(40 * 1.5);
    const green = px(run([[255, 0, 0, 255]], 'hue', { shift: 120 }));
    expect(green).toEqual([0, 255, 0, 255]);
  });

  it('temperature, colorize and black & white', () => {
    const warm = px(run([gray], 'temperature', { temperature: 100 }));
    expect(warm[0]).toBeGreaterThan(100);
    expect(warm[2]).toBeLessThan(100);
    const tinted = px(run([gray], 'colorize', { hue: 240, saturation: 100, strength: 100 }));
    expect(rgb2hsv([tinted[0] / 255, tinted[1] / 255, tinted[2] / 255])[0]).toBeCloseTo(240 / 360, 1);
    expect(px(run([[255, 0, 0, 255]], 'grayscale'))).toEqual([54, 54, 54, 255]);
    expect(px(run([[255, 0, 0, 255]], 'grayscale', { red: 100, green: 0, blue: 0 }))).toEqual([
      255, 255, 255, 255,
    ]);
  });

  it('invert, threshold, posterize and levels', () => {
    expect(px(run([[10, 20, 30, 128]], 'invert'))).toEqual([245, 235, 225, 128]);
    expect(px(run([[200, 200, 200, 255]], 'threshold'))).toEqual([255, 255, 255, 255]);
    expect(px(run([[60, 60, 60, 255]], 'threshold'))).toEqual([0, 0, 0, 255]);
    const soft = px(run([[128, 128, 128, 255]], 'threshold', { level: 128, smooth: 50 }));
    expect(soft[0]).toBeGreaterThan(100);
    expect(soft[0]).toBeLessThan(155);
    expect(px(run([[100, 140, 250, 255]], 'posterize', { levels: 2 }))).toEqual([0, 255, 255, 255]);
    const lv = run(
      [
        [50, 50, 50, 255],
        [200, 200, 200, 255],
        [125, 125, 125, 255],
      ],
      'levels',
      { black: 50, white: 200 },
    );
    expect(px(lv, 0)[0]).toBe(0);
    expect(px(lv, 1)[0]).toBe(255);
    expect(Math.abs(px(lv, 2)[0] - 127.5)).toBeLessThanOrEqual(1);
  });

  it('blurs without dark fringes at transparent edges', () => {
    const clear: Px = [0, 0, 0, 0];
    const red: Px = [255, 0, 0, 255];
    const out = run([clear, clear, red, clear, clear], 'blur', { radius: 1 });
    const edge = px(out, 1);
    expect(edge[3]).toBeGreaterThan(0);
    expect(edge[3]).toBeLessThan(255);
    // The color of a blurred transparent edge stays pure red.
    expect(edge.slice(0, 3)).toEqual([255, 0, 0]);
    // Total coverage is kept.
    const alpha = [0, 1, 2, 3, 4].reduce((s, i) => s + px(out, i)[3], 0);
    expect(alpha).toBeGreaterThan(245);
    expect(alpha).toBeLessThan(265);
  });

  it('sharpens edges unless the difference is under the threshold', () => {
    const row: Px[] = [
      [80, 80, 80, 255],
      [80, 80, 80, 255],
      [160, 160, 160, 255],
      [160, 160, 160, 255],
    ];
    const sharp = run(row, 'sharpen', { amount: 200, radius: 1 });
    expect(px(sharp, 1)[0]).toBeLessThan(80);
    expect(px(sharp, 2)[0]).toBeGreaterThan(160);
    const kept = run(row, 'sharpen', { amount: 200, radius: 1, threshold: 255 });
    expect(Array.from(kept.data)).toEqual(row.flat());
  });

  it('scales radii with the output size', () => {
    const row: Px[] = [
      [0, 0, 0, 255],
      [255, 255, 255, 255],
      [0, 0, 0, 255],
    ];
    const full = applyAdjustments(image(row), [createAdjustment('blur', { radius: 2 })], 1);
    const tiny = applyAdjustments(image(row), [createAdjustment('blur', { radius: 2 })], 0.01);
    expect(px(full, 1)[0]).toBeLessThan(255);
    expect(Array.from(tiny.data)).toEqual(row.flat());
  });

  it('runs a stack in order and leaves the input untouched', () => {
    const input = image([[100, 100, 100, 255]]);
    const before = Array.from(input.data);
    const brighter = createAdjustment('brightness', { amount: 50 });
    const poster = createAdjustment('posterize', { levels: 2 });
    const a = applyAdjustments(input, [brighter, poster]);
    const b = applyAdjustments(input, [poster, brighter]);
    expect(Array.from(input.data)).toEqual(before);
    expect(px(a)[0]).toBe(255);
    expect(px(b)[0]).toBe(64);
  });
});
