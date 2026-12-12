import { describe, expect, it } from 'vitest';
import {
  GRADIENT_PRESETS,
  createGradient,
  fillIsTranslucent,
  formatColor,
  gradientCss,
  insertStop,
  linearGradientLine,
  moveStop,
  opaqueColor,
  parseColor,
  radialGradientCircle,
  removeStop,
  reverseStops,
  sameGradient,
  sampleGradient,
  swapEndColors,
  withAlpha,
} from '@core/fill';
import { FillSchema, GradientSchema, type Gradient } from '@core/model';

const stops = (...list: [number, string][]) => list.map(([offset, color]) => ({ offset, color }));
const gradient = (list: [number, string][]): Gradient => ({
  ...createGradient('#000000', '#ffffff'),
  stops: stops(...list),
});

describe('colors', () => {
  it('reads short, long and translucent hex colors', () => {
    expect(parseColor('#f80')).toEqual({ r: 255, g: 136, b: 0, a: 1 });
    expect(parseColor('#ff880080').a).toBeCloseTo(0.5, 2);
    expect(formatColor(parseColor('#FF8800'))).toBe('#ff8800');
    expect(withAlpha('#ff8800', 0.5)).toBe('#ff880080');
    expect(withAlpha('#ff880080', 1)).toBe('#ff8800');
    expect(opaqueColor('#ff880080')).toBe('#ff8800');
  });
});

describe('gradient schema', () => {
  it('takes 2 to 8 stops with offsets between 0 and 1', () => {
    const ok = (list: [number, string][]) => GradientSchema.safeParse(gradient(list)).success;
    expect(ok([[0, '#000000']])).toBe(false);
    expect(
      ok([
        [0, '#000000'],
        [1, '#ffffff80'],
      ]),
    ).toBe(true);
    expect(
      ok([
        [0, '#000000'],
        [1.2, '#ffffff'],
      ]),
    ).toBe(false);
    const many = (n: number) =>
      Array.from({ length: n }, (_, i): [number, string] => [i / (n - 1), '#123456']);
    expect(ok(many(8))).toBe(true);
    expect(ok(many(9))).toBe(false);
  });

  it('puts stops in offset order', () => {
    const fill = FillSchema.parse({
      type: 'gradient',
      ...gradient([
        [1, '#0000ff'],
        [0.5, '#00ff00'],
        [0, '#ff0000'],
      ]),
    });
    expect(fill.type === 'gradient' && fill.stops.map((s) => s.offset)).toEqual([0, 0.5, 1]);
  });

  it('every preset is valid', () => {
    for (const p of GRADIENT_PRESETS) expect(GradientSchema.parse(p.gradient)).toEqual(p.gradient);
  });
});

describe('sampling', () => {
  const g = stops([0.2, '#000000'], [0.6, '#ff0000'], [1, '#ff000000']);
  it('mixes colors and alpha, holding the ends', () => {
    expect(sampleGradient(g, 0)).toBe('#000000');
    expect(sampleGradient(g, 0.4)).toBe('#800000');
    expect(sampleGradient(g, 0.7)).toBe('#ff0000bf');
    expect(sampleGradient(g, 1)).toBe('#ff000000');
  });
  it('keeps hard edges where two stops share an offset', () => {
    const hard = stops([0, '#ffffff'], [0.5, '#ffffff'], [0.5, '#000000'], [1, '#000000']);
    expect(sampleGradient(hard, 0.49)).toBe('#ffffff');
    expect(sampleGradient(hard, 0.51)).toBe('#000000');
  });
});

describe('geometry', () => {
  const box = { x: 10, y: 20, width: 40, height: 30 };
  it('spans the box at any angle', () => {
    expect(linearGradientLine(box, 0)).toEqual({ from: { x: 10, y: 35 }, to: { x: 50, y: 35 } });
    const down = linearGradientLine(box, 90);
    expect(down.from.y).toBeCloseTo(20);
    expect(down.to.y).toBeCloseTo(50);
    const diagonal = linearGradientLine(box, 45);
    expect(Math.hypot(diagonal.to.x - diagonal.from.x, diagonal.to.y - diagonal.from.y)).toBeCloseTo(
      (40 + 30) * Math.SQRT1_2,
    );
  });
  it('a centered radius of 1 reaches the corners', () => {
    expect(radialGradientCircle(box, { center: { x: 0.5, y: 0.5 }, radius: 1 })).toEqual({
      center: { x: 30, y: 35 },
      radius: 25,
    });
  });
});

describe('editing stops', () => {
  const three = stops([0, '#111111'], [0.5, '#222222'], [1, '#333333']);
  it('moves a stop past another and says where it went', () => {
    const { stops: next, index } = moveStop(three, 0, 0.8);
    expect(index).toBe(1);
    expect(next.map((s) => s.color)).toEqual(['#222222', '#111111', '#333333']);
    expect(moveStop(three, 1, 4).stops.at(-1)!.offset).toBe(1);
  });
  it('adds up to eight stops and keeps at least two', () => {
    const added = insertStop(three, { offset: 0.25, color: '#abcdef' })!;
    expect(added.index).toBe(1);
    expect(insertStop([...three, ...three, ...stops([0, '#000000'], [0, '#000000'])], three[0]!)).toBeNull();
    expect(removeStop(three, 1)!.map((s) => s.color)).toEqual(['#111111', '#333333']);
    expect(removeStop(three.slice(0, 2), 0)).toBeNull();
  });
  it('reverses the run and swaps only the end colors', () => {
    const uneven = stops([0, '#111111'], [0.2, '#222222'], [1, '#333333']);
    expect(reverseStops(uneven)).toEqual(stops([0, '#333333'], [0.8, '#222222'], [1, '#111111']));
    expect(swapEndColors(uneven)).toEqual(stops([0, '#333333'], [0.2, '#222222'], [1, '#111111']));
  });
  it('compares what shows, not hidden settings', () => {
    const a = createGradient('#000000', '#FFFFFF');
    expect(sameGradient(a, { ...createGradient('#000000', '#ffffff'), radius: 2 })).toBe(true);
    expect(sameGradient(a, { ...a, angle: 0 })).toBe(false);
  });
});

describe('previews', () => {
  it('writes CSS that matches the canvas angle and samples alpha changes', () => {
    expect(gradientCss(createGradient('#000000', '#ffffff'))).toBe(
      'linear-gradient(180deg, #000000 0%, #ffffff 100%)',
    );
    expect(gradientCss(createGradient('#ff0000', '#0000ff00')).split('%').length).toBe(10);
  });
  it('knows which fills let the page through', () => {
    expect(fillIsTranslucent({ type: 'color', color: '#ffffff' })).toBe(false);
    expect(fillIsTranslucent({ type: 'color', color: '#ffffff80' })).toBe(true);
    expect(fillIsTranslucent({ type: 'gradient', ...createGradient('#ffffff', '#ffffff00') })).toBe(true);
  });
});
