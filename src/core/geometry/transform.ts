import type { Element, ElementId, Point, Rect } from '../model';
import { elementBounds, unionRects } from './rects';

/**
 * Gives an element a new box and rotation. Groups scale and move their children
 * so they keep their place inside the group.
 */
export function setElementBox(e: Element, box: Rect, rotation = e.rotation, inGroup = false) {
  if (e.type === 'group') {
    const sx = e.width > 0 ? box.width / e.width : 1;
    const sy = e.height > 0 ? box.height / e.height : 1;
    const map = (p: Point): Point => ({ x: box.x + (p.x - e.x) * sx, y: box.y + (p.y - e.y) * sy });
    for (const child of e.children) {
      const tl = map({ x: child.x, y: child.y });
      setElementBox(
        child,
        { x: tl.x, y: tl.y, width: child.width * sx, height: child.height * sy },
        child.rotation,
        true,
      );
    }
  } else if (e.type === 'balloon') {
    const sx = e.width > 0 ? box.width / e.width : 1;
    const sy = e.height > 0 ? box.height / e.height : 1;
    const sameSize = Math.abs(box.width - e.width) < 1e-9 && Math.abs(box.height - e.height) < 1e-9;
    // Tails keep pointing at the speaker when the balloon alone is resized or
    // rotated; they move with it when it is moved, and scale with a group.
    if (inGroup || sameSize) {
      for (const tail of e.tails) {
        tail.tip = { x: box.x + (tail.tip.x - e.x) * sx, y: box.y + (tail.tip.y - e.y) * sy };
      }
    }
  }
  e.x = box.x;
  e.y = box.y;
  e.width = Math.max(0, box.width);
  e.height = Math.max(0, box.height);
  e.rotation = normalizeDegrees(rotation);
}

/** Moves an element (and a group's children, and balloon tails) by a delta. */
export function translateElement(e: Element, dx: number, dy: number) {
  e.x += dx;
  e.y += dy;
  if (e.type === 'group') for (const child of e.children) translateElement(child, dx, dy);
  if (e.type === 'balloon') for (const tail of e.tails) tail.tip = { x: tail.tip.x + dx, y: tail.tip.y + dy };
}

/** Maps an angle to (-180, 180]. */
export function normalizeDegrees(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return Math.abs(d) < 1e-9 ? 0 : d;
}

/** New box of one element when a selection is resized as a whole. */
export interface BoxChange {
  id: ElementId;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Resizes several elements together so their combined bounds become `to`:
 * centers keep their relative position and sizes scale per axis.
 */
export function scaleSelection(elements: readonly Element[], to: Rect): BoxChange[] {
  const from = unionRects(elements.map(elementBounds));
  if (!from) return [];
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  return elements.map((e) => {
    const c = { x: e.x + e.width / 2, y: e.y + e.height / 2 };
    const cx = to.x + (c.x - from.x) * sx;
    const cy = to.y + (c.y - from.y) * sy;
    const width = e.width * sx;
    const height = e.height * sy;
    return { id: e.id, x: cx - width / 2, y: cy - height / 2, width, height };
  });
}
