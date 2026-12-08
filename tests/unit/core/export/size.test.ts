import { describe, expect, it } from 'vitest';
import { canvasFits, MAX_CANVAS_AREA, MAX_CANVAS_SIDE, maxDpi, renderArea, tiles } from '@core/export';
import { createProject } from '@core/model';

const settings = () => createProject({ name: 'Sizes' }).settings;

describe('render sizes', () => {
  it('measures the trim, or the trim with bleed, at a DPI', () => {
    const s = { ...settings(), width: 254, height: 381, bleed: 3.175 };
    expect(renderArea(s, 100, false)).toMatchObject({ width: 1000, height: 1500, rect: { x: 0, y: 0 } });
    const bleed = renderArea(s, 100, true);
    expect(bleed.rect).toEqual({ x: -3.175, y: -3.175, width: 260.35, height: 387.35 });
    expect([bleed.width, bleed.height]).toEqual([1025, 1525]);
  });

  it('knows what the browser can draw and the highest DPI that fits', () => {
    expect(canvasFits(MAX_CANVAS_SIDE, 1000)).toBe(true);
    expect(canvasFits(MAX_CANVAS_SIDE + 1, 1000)).toBe(false);
    const s = settings();
    const dpi = maxDpi(s, true);
    const at = renderArea(s, dpi, true);
    expect(canvasFits(at.width, at.height)).toBe(true);
    const over = renderArea(s, dpi + 1, true);
    expect(canvasFits(over.width, over.height)).toBe(false);
    expect(at.width * at.height).toBeLessThanOrEqual(MAX_CANVAS_AREA);
  });

  it('splits big renders into tiles that cover every pixel once', () => {
    const grid = tiles(10000, 5000, 4096);
    expect(grid).toHaveLength(6);
    expect(grid.at(-1)).toEqual({ x: 8192, y: 4096, width: 1808, height: 904 });
    expect(grid.reduce((n, t) => n + t.width * t.height, 0)).toBe(10000 * 5000);
    expect(tiles(300, 200)).toEqual([{ x: 0, y: 0, width: 300, height: 200 }]);
  });
});
