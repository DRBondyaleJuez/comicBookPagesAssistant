/**
 * Gradients on the canvas. The geometry comes from @core/fill, so the editor,
 * thumbnails and the export all draw the same thing.
 */
import type Konva from 'konva';
import { linearGradientLine, radialGradientCircle } from '@core/fill';
import type { Gradient, Rect } from '@core/model';

/** Konva fill settings for a gradient across `box`. */
export function gradientProps(g: Gradient, box: Rect): Konva.ShapeConfig {
  const stops = g.stops.flatMap((s) => [s.offset, s.color]);
  if (g.kind === 'linear') {
    const { from, to } = linearGradientLine(box, g.angle);
    return {
      fillPriority: 'linear-gradient',
      fillLinearGradientStartPoint: from,
      fillLinearGradientEndPoint: to,
      fillLinearGradientColorStops: stops,
    };
  }
  const { center, radius } = radialGradientCircle(box, g);
  return {
    fillPriority: 'radial-gradient',
    fillRadialGradientStartPoint: center,
    fillRadialGradientStartRadius: 0,
    fillRadialGradientEndPoint: center,
    fillRadialGradientEndRadius: radius,
    fillRadialGradientColorStops: stops,
  };
}

/** A canvas gradient across `box`, in the current transform's units. */
export function canvasGradient(ctx: CanvasRenderingContext2D, g: Gradient, box: Rect): CanvasGradient {
  let gradient: CanvasGradient;
  if (g.kind === 'linear') {
    const { from, to } = linearGradientLine(box, g.angle);
    gradient = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
  } else {
    const { center, radius } = radialGradientCircle(box, g);
    gradient = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
  }
  for (const s of g.stops) gradient.addColorStop(s.offset, s.color);
  return gradient;
}

/** Room around a layer for antialiasing, device px. */
const LAYER_MARGIN = 2;

/**
 * Draws through an offscreen layer covering `box` (current units), so masks
 * and erasing only touch what `draw` paints, then puts the layer on `ctx`
 * with its current alpha and blend mode. Only the visible part is allocated.
 */
export function paintLayer(
  ctx: CanvasRenderingContext2D,
  box: Rect,
  draw: (layer: CanvasRenderingContext2D) => void,
): void {
  const t = ctx.getTransform();
  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ].map(([x, y]) => ({ x: t.a * x! + t.c * y! + t.e, y: t.b * x! + t.d * y! + t.f }));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const left = Math.max(0, Math.floor(Math.min(...xs)) - LAYER_MARGIN);
  const top = Math.max(0, Math.floor(Math.min(...ys)) - LAYER_MARGIN);
  const right = Math.min(ctx.canvas.width, Math.ceil(Math.max(...xs)) + LAYER_MARGIN);
  const bottom = Math.min(ctx.canvas.height, Math.ceil(Math.max(...ys)) + LAYER_MARGIN);
  if (right <= left || bottom <= top) return;
  const canvas = document.createElement('canvas');
  canvas.width = right - left;
  canvas.height = bottom - top;
  const layer = canvas.getContext('2d')!;
  layer.setTransform(t.a, t.b, t.c, t.d, t.e - left, t.f - top);
  draw(layer);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(canvas, left, top);
  ctx.restore();
  // Frees the pixels now instead of at the next garbage collection.
  canvas.width = canvas.height = 0;
}
