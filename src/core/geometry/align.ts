import type { Point, Rect } from '../model';

export type AlignEdge = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';
/** Equal distance between centers, or equal gaps between edges. */
export type DistributeMode = 'centers' | 'spacing';

/** How far each box must move so its `edge` lines up with the same edge of `target`. */
export function alignDeltas(boxes: readonly Rect[], edge: AlignEdge, target: Rect): Point[] {
  return boxes.map((b) => {
    switch (edge) {
      case 'left':
        return { x: target.x - b.x, y: 0 };
      case 'hcenter':
        return { x: target.x + target.width / 2 - (b.x + b.width / 2), y: 0 };
      case 'right':
        return { x: target.x + target.width - (b.x + b.width), y: 0 };
      case 'top':
        return { x: 0, y: target.y - b.y };
      case 'vcenter':
        return { x: 0, y: target.y + target.height / 2 - (b.y + b.height / 2) };
      case 'bottom':
        return { x: 0, y: target.y + target.height - (b.y + b.height) };
    }
  });
}

/**
 * How far each box must move to spread the boxes evenly along an axis. Without
 * `area` the outermost boxes stay put; with it they move to the area's edges.
 */
export function distributeDeltas(
  boxes: readonly Rect[],
  axis: DistributeAxis,
  mode: DistributeMode,
  area?: Rect,
): Point[] {
  const pos = (r: Rect) => (axis === 'horizontal' ? r.x : r.y);
  const size = (r: Rect) => (axis === 'horizontal' ? r.width : r.height);
  const delta = (d: number): Point => (axis === 'horizontal' ? { x: d, y: 0 } : { x: 0, y: d });
  const out: Point[] = boxes.map(() => ({ x: 0, y: 0 }));
  const n = boxes.length;
  if (n < 2) return out;

  const key = (r: Rect) => (mode === 'centers' ? pos(r) + size(r) / 2 : pos(r));
  const order = [...boxes.keys()].sort((a, b) => key(boxes[a]!) - key(boxes[b]!));
  const first = boxes[order[0]!]!;
  const last = boxes[order[n - 1]!]!;
  const start = area ? pos(area) : pos(first);
  const end = area ? pos(area) + size(area) : pos(last) + size(last);

  if (mode === 'centers') {
    const c0 = start + size(first) / 2;
    const c1 = end - size(last) / 2;
    order.forEach((i, k) => {
      const b = boxes[i]!;
      const target = c0 + ((c1 - c0) * k) / (n - 1);
      out[i] = delta(target - (pos(b) + size(b) / 2));
    });
  } else {
    const total = order.reduce((sum, i) => sum + size(boxes[i]!), 0);
    const gap = (end - start - total) / (n - 1);
    let cursor = start;
    for (const i of order) {
      const b = boxes[i]!;
      out[i] = delta(cursor - pos(b));
      cursor += size(b) + gap;
    }
  }
  return out;
}

/** Rotates a point around a center by `degrees` (clockwise on screen, y down). */
export function rotatePoint(p: Point, center: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return { x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}
