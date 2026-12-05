import type { Element, Point, Rect } from '../model';

export function rectCenter(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Axis-aligned bounds of a rectangle rotated by `degrees` around its center. */
export function rotatedBounds(r: Rect, degrees: number): Rect {
  if (!degrees || degrees % 360 === 0) return { ...r };
  const a = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  const w = r.width * cos + r.height * sin;
  const h = r.width * sin + r.height * cos;
  const c = rectCenter(r);
  return { x: c.x - w / 2, y: c.y - h / 2, width: w, height: h };
}

export function elementBox(e: Element): Rect {
  return { x: e.x, y: e.y, width: e.width, height: e.height };
}

/** On-page bounds of an element, including its rotation. */
export function elementBounds(e: Element): Rect {
  return rotatedBounds(elementBox(e), e.rotation);
}

export function unionRects(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

/** Normalizes a rectangle given by two corners. */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}
