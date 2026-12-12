/**
 * Transparency gradients on images: how much of an image shows at each point
 * of the frame it fills. Only alpha changes; the asset is never touched.
 */
import type { FadeStop, Gradient, ImageFade, ImageFill, Point, Rect } from '../model';
import { interpolateStops, linearGradientLine, radialGradientCircle, withAlpha } from './gradient';

/** A fade from fully visible to transparent, top to bottom unless overridden. */
export function createFade(overrides: Partial<ImageFade> = {}): ImageFade {
  return {
    kind: 'linear',
    stops: [
      { offset: 0, alpha: 1 },
      { offset: 1, alpha: 0 },
    ],
    angle: 90,
    center: { x: 0.5, y: 0.5 },
    radius: 1,
    ...overrides,
  };
}

const stops = (...list: [offset: number, alpha: number][]): FadeStop[] =>
  list.map(([offset, alpha]) => ({ offset, alpha }));

export const FADE_PRESETS: { id: string; name: string; fade: ImageFade }[] = [
  { id: 'bottom', name: 'Fade from the bottom', fade: createFade({ stops: stops([0.4, 1], [1, 0]) }) },
  { id: 'top', name: 'Fade from the top', fade: createFade({ stops: stops([0, 0], [0.6, 1]) }) },
  {
    id: 'sides',
    name: 'Fade from the sides',
    fade: createFade({ angle: 0, stops: stops([0, 0], [0.3, 1], [0.7, 1], [1, 0]) }),
  },
  {
    id: 'edges',
    name: 'Fade from the edges',
    fade: createFade({ kind: 'radial', radius: 0.75, stops: stops([0.45, 1], [1, 0]) }),
  },
];

/** The fade's alpha at `t` along its gradient; the end values hold outside the stops. */
export function sampleFade(list: readonly FadeStop[], t: number): number {
  return interpolateStops(list, t, (a, b, k) => a.alpha + (b.alpha - a.alpha) * k);
}

/** The fade as a black gradient whose alpha is the mask, for drawing and previews. */
export function fadeGradient(fade: ImageFade): Gradient {
  return {
    ...fade,
    stops: fade.stops.map((s) => ({ offset: s.offset, color: withAlpha('#000000', s.alpha) })),
  };
}

/** How far along a gradient (0..1 and beyond) a point of its box lies. */
export function gradientOffsetAt(
  g: Pick<Gradient, 'kind' | 'angle' | 'center' | 'radius'>,
  box: Rect,
  p: Point,
): number {
  if (g.kind === 'radial') {
    const { center, radius } = radialGradientCircle(box, g);
    return Math.hypot(p.x - center.x, p.y - center.y) / radius;
  }
  const { from, to } = linearGradientLine(box, g.angle);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  return length > 0 ? ((p.x - from.x) * dx + (p.y - from.y) * dy) / length : 0;
}

/** The alpha an image fill multiplies its pixels by at a point of its frame: opacity times fade. */
export function imageAlphaAt(image: Pick<ImageFill, 'opacity' | 'fade'>, frame: Rect, p: Point): number {
  const { fade, opacity } = image;
  return fade ? opacity * sampleFade(fade.stops, gradientOffsetAt(fade, frame, p)) : opacity;
}

export const sameFade = (a: ImageFade, b: ImageFade) =>
  a.kind === b.kind &&
  JSON.stringify(a.stops) === JSON.stringify(b.stops) &&
  (a.kind === 'linear'
    ? a.angle === b.angle
    : a.radius === b.radius && a.center.x === b.center.x && a.center.y === b.center.y);
