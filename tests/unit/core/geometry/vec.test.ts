import { describe, expect, it } from 'vitest';
import {
  centroid,
  closestOnSegment,
  inscribedRect,
  interiorPoint,
  lineCrossings,
  pointOnSegmentT,
  polygonContains,
  segmentIntersection,
  segmentsCross,
  signedArea,
  simplifyPolygon,
} from '@core/geometry';

const p = (x: number, y: number) => ({ x, y });

describe('segments', () => {
  it('intersects crossing segments with parameters', () => {
    const hit = segmentIntersection(p(0, 0), p(10, 0), p(4, -5), p(4, 5));
    expect(hit?.point).toEqual(p(4, 0));
    expect(hit?.t).toBeCloseTo(0.4);
    expect(hit?.u).toBeCloseTo(0.5);
  });

  it('returns null for parallel and disjoint segments', () => {
    expect(segmentIntersection(p(0, 0), p(10, 0), p(0, 1), p(10, 1))).toBeNull();
    expect(segmentIntersection(p(0, 0), p(1, 0), p(5, -1), p(5, 1))).toBeNull();
  });

  it('finds the parameter of a point on a segment', () => {
    expect(pointOnSegmentT(p(2.5, 2.5), p(0, 0), p(10, 10))).toBeCloseTo(0.25);
    expect(pointOnSegmentT(p(3, 2), p(0, 0), p(10, 10))).toBeNull();
  });

  it('clamps the closest point to the segment', () => {
    expect(closestOnSegment(p(-5, 3), p(0, 0), p(10, 0))).toMatchObject({ point: p(0, 0), t: 0 });
    expect(closestOnSegment(p(5, 3), p(0, 0), p(10, 0)).dist).toBeCloseTo(3);
  });

  it('tells crossing from touching at a shared end', () => {
    expect(segmentsCross(p(0, 0), p(10, 0), p(10, 0), p(10, 10))).toBe(false);
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, -5), p(5, 5))).toBe(true);
    // A T touch without a shared node counts as a crossing.
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, 0), p(5, 5))).toBe(true);
    // Collinear overlap.
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, 0), p(15, 0))).toBe(true);
    expect(segmentsCross(p(0, 0), p(10, 0), p(10, 0), p(15, 0))).toBe(false);
  });
});

describe('polygons', () => {
  const square = [p(0, 0), p(10, 0), p(10, 10), p(0, 10)];
  const ushape = [p(0, 0), p(3, 0), p(3, 7), p(7, 7), p(7, 0), p(10, 0), p(10, 10), p(0, 10)];

  it('has positive area when clockwise on screen', () => {
    expect(signedArea(square)).toBe(100);
    expect(signedArea([...square].reverse())).toBe(-100);
  });

  it('computes centroid and containment', () => {
    expect(centroid(square)).toEqual(p(5, 5));
    expect(polygonContains(square, p(5, 5))).toBe(true);
    expect(polygonContains(square, p(15, 5))).toBe(false);
  });

  it('finds an interior point even when the centroid is outside', () => {
    expect(polygonContains(ushape, centroid(ushape))).toBe(false);
    expect(polygonContains(ushape, interiorPoint(ushape))).toBe(true);
  });

  it('removes collinear and repeated vertices', () => {
    expect(simplifyPolygon([p(0, 0), p(5, 0), p(10, 0), p(10, 0), p(10, 10), p(0, 10)])).toHaveLength(4);
  });

  it('lists line crossings in order', () => {
    expect(lineCrossings(square, p(-5, 5), p(1, 0))).toEqual([5, 15]);
  });
});

describe('inscribedRect', () => {
  it('gives a rectangle its own box', () => {
    expect(inscribedRect([p(0, 0), p(20, 0), p(20, 10), p(0, 10)])).toEqual({
      x: 0,
      y: 0,
      width: 20,
      height: 10,
    });
  });

  it('finds a large rectangle inside a triangle', () => {
    const tri = [p(0, 0), p(100, 0), p(0, 100)];
    const r = inscribedRect(tri);
    // The best possible is 50 × 50 = 2500; allow some slack for the search.
    expect(r.width * r.height).toBeGreaterThan(2000);
    for (const c of [
      p(r.x, r.y),
      p(r.x + r.width, r.y),
      p(r.x, r.y + r.height),
      p(r.x + r.width, r.y + r.height),
    ]) {
      expect(c.x + c.y).toBeLessThanOrEqual(100.001);
      expect(c.x).toBeGreaterThanOrEqual(-0.001);
      expect(c.y).toBeGreaterThanOrEqual(-0.001);
    }
  });
});
