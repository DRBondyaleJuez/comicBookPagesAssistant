import { describe, expect, it } from 'vitest';
import { focusLines, speedLines, textureTile, toneCell, toneDot } from '@core/fx';

const box = { x: 10, y: 20, width: 100, height: 60 };

describe('focus lines', () => {
  const params = {
    center: { x: 0.5, y: 0.5 },
    count: 60,
    thickness: 1.5,
    variation: 0.5,
    innerRadius: 0.4,
    seed: 7,
  };

  it('makes one wedge per line, pointing at the center and leaving the box', () => {
    const lines = focusLines(box, params);
    expect(lines).toHaveLength(60);
    const cx = 60;
    const cy = 50;
    for (const [tip, a, b] of lines) {
      // The tip stays out of the clear ellipse (40 % of 50 × 30).
      const e = ((tip!.x - cx) / 20) ** 2 + ((tip!.y - cy) / 12) ** 2;
      expect(e).toBeGreaterThanOrEqual(0.999);
      // The far ends are outside the box.
      const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
      const inside =
        mid.x > box.x && mid.x < box.x + box.width && mid.y > box.y && mid.y < box.y + box.height;
      expect(inside).toBe(false);
      expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeLessThanOrEqual(1.5 + 1e-9);
    }
  });

  it('is the same for the same seed and different for another', () => {
    expect(focusLines(box, params)).toEqual(focusLines(box, params));
    expect(focusLines(box, { ...params, seed: 8 })).not.toEqual(focusLines(box, params));
  });

  it('spaces lines evenly without variation', () => {
    const lines = focusLines(box, { ...params, count: 4, variation: 0, innerRadius: 0 });
    const angles = lines.map(([, a, b]) => Math.atan2((a!.y + b!.y) / 2 - 50, (a!.x + b!.x) / 2 - 60));
    expect(angles.map((a) => Math.round((a * 180) / Math.PI))).toEqual([0, 90, 180, -90]);
  });
});

describe('speed lines', () => {
  const params = { angle: 0, count: 20, thickness: 1, variation: 0, taper: 1, length: 0.6, seed: 1 };

  it('runs along the motion, thick at the leading end and pointed at the start', () => {
    const lines = speedLines(box, params);
    expect(lines).toHaveLength(20);
    for (const [s0, e0, e1, s1] of lines) {
      // Horizontal motion: start is left of the end.
      expect(s0!.x).toBeLessThan(e0!.x);
      expect(Math.abs(e1!.y - e0!.y)).toBeCloseTo(1);
      expect(Math.abs(s1!.y - s0!.y)).toBeCloseTo(0);
      expect(e0!.x - s0!.x).toBeCloseTo(60);
    }
    // Spread evenly across the box height.
    const ys = lines.map((l) => (l[1]!.y + l[2]!.y) / 2);
    expect(ys[0]).toBeCloseTo(21.5);
    expect(ys.at(-1)).toBeCloseTo(78.5);
  });

  it('follows the angle', () => {
    const [line] = speedLines(box, { ...params, angle: 90, count: 1 });
    expect(Math.abs(line![1]!.x - line![0]!.x)).toBeLessThan(1);
    expect(line![1]!.y).toBeGreaterThan(line![0]!.y);
  });
});

describe('screentone', () => {
  it('grows dots with the value, then inverts', () => {
    expect(toneDot(0)).toEqual({ radius: 0, inverted: false });
    const a = toneDot(0.2);
    const b = toneDot(0.5);
    expect(b.radius).toBeGreaterThan(a.radius);
    // Coverage of a circle in a unit cell equals the value.
    expect(Math.PI * b.radius ** 2).toBeCloseTo(0.5);
    const c = toneDot(0.9);
    expect(c.inverted).toBe(true);
    expect(1 - Math.PI * c.radius ** 2).toBeCloseTo(0.9);
    expect(toneDot(1)).toEqual({ radius: 0, inverted: true });
  });

  it('converts screen ruling to a cell size', () => {
    expect(toneCell(25.4)).toBe(1);
    expect(toneCell(60)).toBeCloseTo(0.4233, 3);
  });
});

describe('paper textures', () => {
  it('makes deterministic tiles of the right size, mostly light', () => {
    for (const kind of ['paper', 'grain', 'canvas', 'newsprint'] as const) {
      const tile = textureTile(kind, 32, 3);
      expect(tile).toHaveLength(32 * 32);
      expect(textureTile(kind, 32, 3)).toEqual(tile);
      const mean = tile.reduce((s, v) => s + v, 0) / tile.length;
      expect(mean).toBeGreaterThan(150);
    }
  });
});
