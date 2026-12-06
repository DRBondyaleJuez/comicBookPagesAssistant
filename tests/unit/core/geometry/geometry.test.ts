import { describe, expect, it } from 'vitest';
import {
  elementBounds,
  gridTargets,
  rectTargets,
  rectsIntersect,
  rotatedBounds,
  scaleSelection,
  setElementBox,
  snapBox,
  unionRects,
} from '@core/geometry';
import { createGroupElement, createShapeElement } from '@core/model';

describe('rects', () => {
  it('computes rotated bounds and unions', () => {
    const r = rotatedBounds({ x: 0, y: 0, width: 20, height: 10 }, 90);
    expect(r.width).toBeCloseTo(10);
    expect(r.height).toBeCloseTo(20);
    expect(r.x).toBeCloseTo(5);
    expect(
      unionRects([
        { x: 0, y: 0, width: 5, height: 5 },
        { x: 10, y: -2, width: 1, height: 1 },
      ]),
    ).toEqual({
      x: 0,
      y: -2,
      width: 11,
      height: 7,
    });
    expect(rectsIntersect({ x: 0, y: 0, width: 5, height: 5 }, { x: 6, y: 0, width: 1, height: 1 })).toBe(
      false,
    );
    expect(elementBounds(createShapeElement({ x: 0, y: 0, width: 10, height: 10 }))).toEqual({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
  });

  it('scales group children with the group box', () => {
    const a = createShapeElement({ x: 0, y: 0, width: 10, height: 10 });
    const b = createShapeElement({ x: 10, y: 10, width: 10, height: 10 });
    const group = createGroupElement([a, b]);
    setElementBox(group, { x: 100, y: 0, width: 40, height: 20 });
    expect(group.children[1]).toMatchObject({ x: 120, y: 10, width: 20, height: 10 });
  });
});

describe('snapBox', () => {
  const page = { x: 0, y: 0, width: 200, height: 300 };

  it('snaps the closest feature within the threshold and reports guides', () => {
    const targets = [
      ...rectTargets(page, 'page'),
      { axis: 'x' as const, value: 50, source: 'guide' as const },
    ];
    const result = snapBox({ x: 48.5, y: 140, width: 20, height: 20 }, targets, 2, page);
    expect(result.dx).toBeCloseTo(1.5);
    // Center 150 matches the page's middle.
    expect(result.dy).toBeCloseTo(0);
    expect(result.guides.map((g) => g.source).sort()).toEqual(['guide', 'page']);
  });

  it('ignores targets beyond the threshold', () => {
    const result = snapBox({ x: 40, y: 40, width: 10, height: 10 }, rectTargets(page, 'page'), 2);
    expect(result).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('measures the gap to an element it aligns with', () => {
    const other = { x: 10, y: 10, width: 20, height: 20 };
    const result = snapBox({ x: 10.6, y: 50, width: 20, height: 10 }, rectTargets(other, 'element', true), 1);
    expect(result.dx).toBeCloseTo(-0.6);
    const left = result.guides.find((g) => g.axis === 'x' && g.value === 10);
    expect(left?.gap?.size).toBeCloseTo(20);
  });

  it('offers grid lines near the box', () => {
    const targets = gridTargets({ x: 12, y: 18, width: 10, height: 10 }, 10, page);
    expect(targets.some((t) => t.axis === 'x' && t.value === 10)).toBe(true);
    expect(snapBox({ x: 12, y: 18, width: 10, height: 10 }, targets, 3).dx).toBeCloseTo(-2);
  });
});

describe('scaleSelection', () => {
  it('scales positions and sizes into the new combined bounds', () => {
    const a = createShapeElement({ x: 0, y: 0, width: 10, height: 10 });
    const b = createShapeElement({ x: 20, y: 10, width: 10, height: 10 });
    const changes = scaleSelection([a, b], { x: 0, y: 0, width: 60, height: 20 });
    expect(changes[0]).toMatchObject({ x: 0, y: 0, width: 20, height: 10 });
    expect(changes[1]).toMatchObject({ x: 40, y: 10, width: 20, height: 10 });
  });
});
