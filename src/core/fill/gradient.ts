/**
 * Gradient math shared by the canvas, thumbnails, export and the fill picker.
 * Gradients are relative to the box they fill, so they follow resizing.
 */
import type { Gradient, GradientStop, Point, Rect } from '../model';

export const MAX_STOPS = 8;
export const MIN_STOPS = 2;

export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0..1 */
  a: number;
}

/** Parses #rgb, #rrggbb and #rrggbbaa. */
export function parseColor(color: string): Rgba {
  let hex = color.replace('#', '');
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  const at = (i: number) => parseInt(hex.slice(i, i + 2), 16) || 0;
  return { r: at(0), g: at(2), b: at(4), a: hex.length === 8 ? at(6) / 255 : 1 };
}

const hex2 = (v: number) =>
  Math.round(Math.min(255, Math.max(0, v)))
    .toString(16)
    .padStart(2, '0');

/** #rrggbb, or #rrggbbaa when not fully opaque. */
export function formatColor({ r, g, b, a }: Rgba): string {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return a >= 1 ? base : base + hex2(a * 255);
}

/** The color without its alpha, as #rrggbb. */
export const opaqueColor = (color: string) => formatColor({ ...parseColor(color), a: 1 });
export const colorAlpha = (color: string) => parseColor(color).a;
export const withAlpha = (color: string, a: number) => formatColor({ ...parseColor(color), a });

/** Stops in offset order (stable, so equal offsets make a hard edge the way they were given). */
export function sortStops<T extends { offset: number }>(stops: readonly T[]): T[] {
  return [...stops].sort((a, b) => a.offset - b.offset);
}

/** Interpolates between the stops around `t` (0..1); outside them the end values hold. */
export function interpolateStops<T extends { offset: number }, R>(
  stops: readonly T[],
  t: number,
  mix: (a: T, b: T, k: number) => R,
): R {
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  if (t <= first.offset) return mix(first, first, 0);
  if (t >= last.offset) return mix(last, last, 0);
  const i = stops.findIndex((s) => s.offset > t);
  const a = stops[i - 1]!;
  const b = stops[i]!;
  return mix(a, b, (t - a.offset) / (b.offset - a.offset));
}

/** The gradient's color at `t`, mixed the way the canvas does (RGB and alpha apart). */
export function sampleGradient(stops: readonly GradientStop[], t: number): string {
  return interpolateStops(stops, t, (a, b, k) => {
    const p = parseColor(a.color);
    const q = parseColor(b.color);
    const m = (x: number, y: number) => x + (y - x) * k;
    return formatColor({ r: m(p.r, q.r), g: m(p.g, q.g), b: m(p.b, q.b), a: m(p.a, q.a) });
  });
}

/** Where a linear gradient starts and ends so that it spans the whole box at its angle. */
export function linearGradientLine(box: Rect, angle: number): { from: Point; to: Point } {
  const a = (angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const half = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return {
    from: { x: cx - dx * half, y: cy - dy * half },
    to: { x: cx + dx * half, y: cy + dy * half },
  };
}

/** Half the box's diagonal: a centered radial gradient of radius 1 reaches the corners. */
export const gradientReach = (box: { width: number; height: number }) =>
  Math.hypot(box.width, box.height) / 2;

export function radialGradientCircle(
  box: Rect,
  g: { center: Point; radius: number },
): { center: Point; radius: number } {
  return {
    center: { x: box.x + g.center.x * box.width, y: box.y + g.center.y * box.height },
    radius: Math.max(gradientReach(box) * g.radius, 1e-6),
  };
}

// ─── Editing ───────────────────────────────────────────────────────────────

export function createGradient(from: string, to: string, overrides: Partial<Gradient> = {}): Gradient {
  return {
    kind: 'linear',
    stops: [
      { offset: 0, color: from },
      { offset: 1, color: to },
    ],
    angle: 90,
    center: { x: 0.5, y: 0.5 },
    radius: 1,
    ...overrides,
  };
}

const round = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

/** Moves a stop; it may pass others. Returns the new list and where the stop ended up. */
export function moveStop<T extends { offset: number }>(
  stops: readonly T[],
  index: number,
  offset: number,
): { stops: T[]; index: number } {
  const moved = { ...stops[index]!, offset: round(offset) };
  const next = sortStops(stops.map((s, i) => (i === index ? moved : s)));
  return { stops: next, index: next.indexOf(moved) };
}

/** Adds a stop at `offset`, or returns null when there are already as many as allowed. */
export function insertStop<T extends { offset: number }>(
  stops: readonly T[],
  stop: T,
): { stops: T[]; index: number } | null {
  if (stops.length >= MAX_STOPS) return null;
  const added = { ...stop, offset: round(stop.offset) };
  const next = sortStops([...stops, added]);
  return { stops: next, index: next.indexOf(added) };
}

/** Removes a stop, or returns null when only two are left. */
export function removeStop<T>(stops: readonly T[], index: number): T[] | null {
  return stops.length > MIN_STOPS ? stops.filter((_, i) => i !== index) : null;
}

/** Runs the stops the other way round. */
export function reverseStops<T extends { offset: number }>(stops: readonly T[]): T[] {
  return [...stops].reverse().map((s) => ({ ...s, offset: round(1 - s.offset) }));
}

/** Exchanges the first and last colors, leaving every position and middle color alone. */
export function swapEndColors(stops: readonly GradientStop[]): GradientStop[] {
  const last = stops.length - 1;
  return stops.map((s, i) =>
    i === 0 ? { ...s, color: stops[last]!.color } : i === last ? { ...s, color: stops[0]!.color } : { ...s },
  );
}

export function sameGradient(a: Gradient, b: Gradient): boolean {
  return (
    a.kind === b.kind &&
    (a.kind === 'linear'
      ? a.angle === b.angle
      : a.center.x === b.center.x && a.center.y === b.center.y && a.radius === b.radius) &&
    a.stops.length === b.stops.length &&
    a.stops.every(
      (s, i) => s.offset === b.stops[i]!.offset && s.color.toLowerCase() === b.stops[i]!.color.toLowerCase(),
    )
  );
}

/**
 * CSS color stops for previews. CSS mixes translucent colors premultiplied and
 * the canvas does not, so stretches that change alpha are sampled in between.
 */
export function cssStops(stops: readonly GradientStop[]): string {
  const out: string[] = [];
  stops.forEach((s, i) => {
    out.push(`${s.color} ${s.offset * 100}%`);
    const next = stops[i + 1];
    if (!next || next.offset === s.offset || colorAlpha(s.color) === colorAlpha(next.color)) return;
    for (let k = 1; k < 8; k++) {
      const t = s.offset + ((next.offset - s.offset) * k) / 8;
      out.push(`${sampleGradient(stops, t)} ${t * 100}%`);
    }
  });
  return out.join(', ');
}

/** A CSS background showing the gradient (close to the canvas, for swatches and buttons). */
export function gradientCss(g: Gradient): string {
  const stops = cssStops(g.stops);
  return g.kind === 'linear'
    ? `linear-gradient(${g.angle + 90}deg, ${stops})`
    : `radial-gradient(circle farthest-corner at ${g.center.x * 100}% ${g.center.y * 100}%, ${stops})`;
}
