import { describe, expect, it } from 'vitest';
import {
  adjustmentDef,
  adjustmentIssue,
  applyAdjustments,
  createAdjustment,
  isNoop,
  paramVisible,
  SELECTIVE_COLOR_PRESETS,
  type PixelImage,
} from '@core/imaging';

type Px = [number, number, number, number];

const RED: Px = [200, 30, 30, 255];
const GREEN: Px = [40, 180, 60, 255];
const BLUE: Px = [40, 70, 200, 255];
const GRAY: Px = [128, 128, 128, 255];
const BLACK: Px = [10, 10, 12, 255];

function run(pixels: Px[], params: Record<string, unknown>): Px[] {
  const img: PixelImage = { width: pixels.length, height: 1, data: Uint8ClampedArray.from(pixels.flat()) };
  const out = applyAdjustments(img, [createAdjustment('selectiveColor', params as never)]);
  return pixels.map((_, i) => Array.from(out.data.slice(i * 4, i * 4 + 4)) as Px);
}
const isGray = ([r, g, b]: Px) => Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1;

describe('selective color', () => {
  it('color splash keeps the target hue and desaturates the rest', () => {
    const [red, green, blue] = run([RED, GREEN, BLUE], { color: '#c81e1e', mode: 'splash' });
    expect(red).toEqual(RED);
    expect(isGray(green!)).toBe(true);
    expect(isGray(blue!)).toBe(true);
  });

  it('strength blends and contrast boosts the desaturated part', () => {
    const [half] = run([GREEN], { color: '#c81e1e', amount: 50 });
    expect(isGray(half!)).toBe(false);
    expect(half![1]).toBeLessThan(GREEN[1]);
    const [flat] = run([GREEN], { color: '#c81e1e' });
    const [punchy] = run([GREEN], { color: '#c81e1e', contrast: 100 });
    // Green's luma is above middle gray, so more contrast makes it lighter.
    expect(punchy![0]).toBeGreaterThan(flat![0]);
  });

  it('falloff gives a soft edge around the hue range', () => {
    const orange: Px = [210, 90, 30, 255];
    const [hard] = run([orange], { color: '#c81e1e', hueRange: 10, falloff: 0 });
    const [soft] = run([orange], { color: '#c81e1e', hueRange: 10, falloff: 100 });
    expect(isGray(hard!)).toBe(true);
    expect(isGray(soft!)).toBe(false);
  });

  it('mono tint maps the rest from black through the target to white', () => {
    const [gray, red] = run([GRAY, RED], { color: '#2f5fb8', mode: 'mono' });
    // Mid gray lands near the target color.
    expect(gray![2]).toBeGreaterThan(gray![0]);
    expect(Math.abs(gray![2] - 0xb8)).toBeLessThan(6);
    // Red (luma below the middle) is a darker shade of the target.
    expect(red![2]).toBeGreaterThan(red![0]);
    const [blue] = run([BLUE], { color: '#2f5fb8', mode: 'mono' });
    expect(blue).toEqual(BLUE);
  });

  it('isolate turns the rest white, black or transparent', () => {
    expect(run([GREEN, RED], { mode: 'isolate', isolate: 'white' })).toEqual([[255, 255, 255, 255], RED]);
    expect(run([GREEN], { mode: 'isolate', isolate: 'black' })[0]).toEqual([0, 0, 0, 255]);
    expect(run([GREEN, RED], { mode: 'isolate', isolate: 'transparent' })).toEqual([
      [...GREEN.slice(0, 3), 0],
      RED,
    ]);
  });

  it('presets are valid and "Ink only" keeps just the dark lines', () => {
    for (const preset of SELECTIVE_COLOR_PRESETS) {
      expect(adjustmentIssue(createAdjustment(preset.type, preset.params)), preset.label).toBeNull();
    }
    const ink = SELECTIVE_COLOR_PRESETS.find((p) => p.id === 'ink-only')!;
    const [black, red, gray] = run([BLACK, RED, GRAY], ink.params);
    expect(black).toEqual(BLACK);
    expect(red).toEqual([255, 255, 255, 255]);
    expect(gray).toEqual([255, 255, 255, 255]);
  });

  it('shows mode-specific settings only when they apply, and is a no-op at zero strength', () => {
    const def = adjustmentDef('selectiveColor')!;
    const contrast = def.params.find((p) => p.key === 'contrast')!;
    const isolate = def.params.find((p) => p.key === 'isolate')!;
    const splash = createAdjustment('selectiveColor');
    const iso = createAdjustment('selectiveColor', { mode: 'isolate' });
    expect([paramVisible(splash, contrast), paramVisible(splash, isolate)]).toEqual([true, false]);
    expect([paramVisible(iso, contrast), paramVisible(iso, isolate)]).toEqual([false, true]);
    expect(isNoop(createAdjustment('selectiveColor', { amount: 0 }))).toBe(true);
    expect(adjustmentIssue(createAdjustment('selectiveColor', { mode: 'sepia' }))).toMatch(/Mode/);
  });
});
