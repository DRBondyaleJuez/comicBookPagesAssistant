import type { Rect } from '../model';

export type SnapAxis = 'x' | 'y';
export type SnapSource = 'guide' | 'grid' | 'page' | 'element';

/** A line something can snap to: x = value (vertical) or y = value (horizontal). */
export interface SnapTarget {
  axis: SnapAxis;
  value: number;
  source: SnapSource;
  /** For element targets, the element's bounds (used to draw the smart guide and the gap). */
  bounds?: Rect;
}

/** A smart guide to draw after snapping, in page mm. */
export interface SnapGuide {
  axis: SnapAxis;
  value: number;
  /** Extent along the other axis. */
  start: number;
  end: number;
  source: SnapSource;
  /** Gap between the moving box and the target element along the guide, in mm. */
  gap?: { from: number; to: number; size: number };
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: SnapGuide[];
}

const features = (box: Rect, axis: SnapAxis): number[] =>
  axis === 'x'
    ? [box.x, box.x + box.width / 2, box.x + box.width]
    : [box.y, box.y + box.height / 2, box.y + box.height];

/** Lines of a rectangle: its edges and center on both axes. */
export function rectTargets(r: Rect, source: SnapSource, withBounds = false): SnapTarget[] {
  const bounds = withBounds ? r : undefined;
  return [
    ...features(r, 'x').map((value) => ({ axis: 'x' as const, value, source, bounds })),
    ...features(r, 'y').map((value) => ({ axis: 'y' as const, value, source, bounds })),
  ];
}

/** Grid lines near the box's features. */
export function gridTargets(box: Rect, spacing: number, area: Rect): SnapTarget[] {
  if (!(spacing > 0)) return [];
  const out: SnapTarget[] = [];
  for (const axis of ['x', 'y'] as const) {
    const lo = axis === 'x' ? area.x : area.y;
    const hi = axis === 'x' ? area.x + area.width : area.y + area.height;
    for (const f of features(box, axis)) {
      const value = Math.round(f / spacing) * spacing;
      if (value >= lo && value <= hi) out.push({ axis, value, source: 'grid' });
    }
  }
  return out;
}

function best(box: Rect, axis: SnapAxis, targets: readonly SnapTarget[], threshold: number): number {
  let delta = 0;
  let distance = threshold;
  let found = false;
  for (const t of targets) {
    if (t.axis !== axis) continue;
    for (const f of features(box, axis)) {
      const d = Math.abs(t.value - f);
      if (d <= distance + 1e-9 && (!found || d < distance)) {
        distance = d;
        delta = t.value - f;
        found = true;
      }
    }
  }
  return delta;
}

/**
 * Snaps a moving box to the nearest target on each axis within `threshold`
 * (page mm) and returns the smart guides to show.
 */
export function snapBox(
  box: Rect,
  targets: readonly SnapTarget[],
  threshold: number,
  page?: Rect,
): SnapResult {
  const dx = best(box, 'x', targets, threshold);
  const dy = best(box, 'y', targets, threshold);
  const moved = { ...box, x: box.x + dx, y: box.y + dy };
  const guides: SnapGuide[] = [];
  const seen = new Set<string>();
  for (const t of targets) {
    const hit = features(moved, t.axis).some((f) => Math.abs(f - t.value) < 1e-6);
    if (!hit) continue;
    const key = `${t.axis}:${t.value.toFixed(4)}:${t.source}:${t.bounds ? `${t.bounds.x},${t.bounds.y}` : ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    guides.push(guideFor(moved, t, page));
  }
  return { dx, dy, guides };
}

function guideFor(box: Rect, t: SnapTarget, page?: Rect): SnapGuide {
  // Extent along the other axis.
  const span = (r: Rect) =>
    (t.axis === 'x' ? [r.y, r.y + r.height] : [r.x, r.x + r.width]) as [number, number];
  const [a0, a1] = span(box);
  if (!t.bounds) {
    const [p0, p1] = page ? span(page) : [a0, a1];
    return { axis: t.axis, value: t.value, start: Math.min(a0, p0), end: Math.max(a1, p1), source: t.source };
  }
  const [b0, b1] = span(t.bounds);
  const guide: SnapGuide = {
    axis: t.axis,
    value: t.value,
    start: Math.min(a0, b0),
    end: Math.max(a1, b1),
    source: t.source,
  };
  if (b1 < a0) guide.gap = { from: b1, to: a0, size: a0 - b1 };
  else if (a1 < b0) guide.gap = { from: a1, to: b0, size: b0 - a1 };
  return guide;
}
