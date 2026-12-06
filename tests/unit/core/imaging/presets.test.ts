import { describe, expect, it } from 'vitest';
import {
  ADJUSTMENT_DEFS,
  BUILT_IN_PRESETS,
  CATEGORY_LABELS,
  cloneAdjustments,
  createAdjustment,
  histogram,
  histogramPath,
  moveItem,
  presetIssue,
  SELECTIVE_COLOR_PRESETS,
} from '@core/imaging';

describe('stack presets', () => {
  it('ships valid built-in presets, including the selective color looks', () => {
    for (const preset of BUILT_IN_PRESETS) {
      expect(presetIssue(preset), preset.name).toBeNull();
      expect(preset.adjustments.length).toBeGreaterThan(0);
      expect(preset.builtIn).toBe(true);
    }
    const names = BUILT_IN_PRESETS.map((p) => p.name);
    for (const p of SELECTIVE_COLOR_PRESETS) expect(names).toContain(p.label);
    expect(new Set(BUILT_IN_PRESETS.map((p) => p.id)).size).toBe(BUILT_IN_PRESETS.length);
  });

  it('every adjustment belongs to a menu category', () => {
    for (const def of Object.values(ADJUSTMENT_DEFS)) expect(CATEGORY_LABELS[def!.category]).toBeTruthy();
  });

  it('clones stacks with fresh ids and deep copies', () => {
    const stack = [
      createAdjustment('colorToTransparent', { keys: [{ color: '#00ff00', seeds: [0.1, 0.2] }] }),
    ];
    const copy = cloneAdjustments(stack);
    expect(copy[0]!.id).not.toBe(stack[0]!.id);
    expect(copy[0]!.params).toEqual(stack[0]!.params);
    expect(copy[0]!.params.keys).not.toBe(stack[0]!.params.keys);
  });

  it('moves items within a list', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b'], 1, 9)).toEqual(['a', 'b']);
  });
});

describe('histogram', () => {
  it('counts RGB and luma, skipping transparent pixels', () => {
    const data = Uint8ClampedArray.from([255, 0, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0, 128, 128, 128, 255]);
    const h = histogram({ width: 4, height: 1, data });
    expect(h.total).toBe(3);
    expect(h.r[255]).toBe(1);
    expect(h.b[255]).toBe(1);
    expect(h.r[9]).toBe(0);
    expect(h.luma[128]).toBe(1);
    expect(h.luma[54]).toBe(1); // pure red: 0.2126 × 255
  });

  it('draws a closed path across the box', () => {
    const bins = new Uint32Array(256);
    bins[100] = 10;
    const d = histogramPath(bins, 255, 50);
    expect(d.startsWith('M0 50')).toBe(true);
    expect(d.endsWith('L255 50Z')).toBe(true);
    expect(d).toContain('L100.0 0.0');
  });
});
