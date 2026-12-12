import { balloonBody, balloonBridge, balloonTails, flattenPath, tracePath, type Path } from '@core/balloons';
import { fillIsTranslucent } from '@core/fill';
import { boundingBox } from '@core/geometry';
import type { BalloonElement, Fill, Rect, Shadow } from '@core/model';
import { canvasGradient, paintLayer } from './gradient';
import { IMAGE_PLACEHOLDER, paintImageFill, type ImageResolver } from './images';

function rgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)}, ${alpha})`;
}

/** A canvas fill style for a color or gradient fill across a box; null for none or images. */
function fillStyle(ctx: CanvasRenderingContext2D, fill: Fill, box: Rect): string | CanvasGradient | null {
  if (fill.type === 'color') return fill.color;
  if (fill.type === 'gradient') return canvasGradient(ctx, fill, box);
  return null;
}

/** Device pixels per mm of the current transform. */
function deviceScale(ctx: CanvasRenderingContext2D) {
  const t = ctx.getTransform();
  return Math.hypot(t.a, t.b) || 1;
}

/**
 * Draws only the shadow of a shape: the shape is drawn far off the canvas and
 * its shadow offset brings the shadow back, so it never darkens the shape.
 */
function drawShadowOnly(ctx: CanvasRenderingContext2D, shadow: Shadow, draw: () => void) {
  const t = ctx.getTransform();
  const k = deviceScale(ctx);
  const shift = 100000 / k;
  ctx.save();
  ctx.shadowColor = rgba(shadow.color, shadow.opacity);
  ctx.shadowBlur = shadow.blur * k;
  ctx.shadowOffsetX = shadow.offsetX * k - t.a * shift;
  ctx.shadowOffsetY = shadow.offsetY * k - t.b * shift;
  ctx.translate(shift, 0);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  draw();
  ctx.restore();
}

interface Outline {
  paths: Path[];
  fill: Fill;
  stroke: BalloonElement['stroke'];
  shadow: Shadow | null;
  /** The box gradients and image fills cover. */
  box: Rect;
  fillKey: string;
}

/**
 * Draws closed paths as one merged shape: the outlines are stroked at twice
 * their width, then every path is filled on top, which hides the strokes
 * where tails join the body. Coordinates are the current transform's (page mm).
 */
function drawOutline(ctx: CanvasRenderingContext2D, o: Outline, images?: ImageResolver) {
  const stroke = o.stroke.width > 0 ? o.stroke : null;
  const style = fillStyle(ctx, o.fill, o.box);
  const filled = o.fill.type !== 'none';
  const traceAll = () => {
    ctx.beginPath();
    for (const p of o.paths) tracePath(ctx, p);
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (o.shadow) {
    drawShadowOnly(ctx, o.shadow, () => {
      if (stroke) {
        ctx.lineWidth = stroke.width * (filled ? 2 : 1);
        traceAll();
        ctx.stroke();
      }
      // Each path on its own: nonzero filling would cut holes where paths overlap the other way round.
      if (filled) {
        for (const p of o.paths) {
          ctx.beginPath();
          tracePath(ctx, p);
          ctx.fill();
        }
      }
    });
  }
  if (filled && fillIsTranslucent(o.fill)) {
    ctx.restore();
    drawTranslucentOutline(ctx, o, images);
    return;
  }
  if (stroke) {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width * (filled ? 2 : 1);
    ctx.setLineDash(stroke.dash);
    traceAll();
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (filled) {
    for (const p of o.paths) {
      ctx.beginPath();
      tracePath(ctx, p);
      if (o.fill.type === 'image') {
        ctx.save();
        ctx.clip();
        if (images) paintImageFill(ctx, images, o.fillKey, o.fill.image, o.box);
        else {
          ctx.fillStyle = IMAGE_PLACEHOLDER;
          ctx.fill();
        }
        ctx.restore();
      } else if (style) {
        ctx.fillStyle = style;
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * The same merged shape when the fill lets the page through: the fill is cut
 * to the union of the paths, and the outline loses its inner half instead of
 * being covered.
 */
function drawTranslucentOutline(ctx: CanvasRenderingContext2D, o: Outline, images?: ImageResolver) {
  const reach = o.stroke.width;
  const bounds = boundingBox(o.paths.flatMap((p) => flattenPath(p).flat()));
  const area = {
    x: bounds.x - reach,
    y: bounds.y - reach,
    width: bounds.width + reach * 2,
    height: bounds.height + reach * 2,
  };
  const fillAll = (layer: CanvasRenderingContext2D) => {
    layer.fillStyle = '#000000';
    for (const p of o.paths) {
      layer.beginPath();
      tracePath(layer, p);
      layer.fill();
    }
  };
  paintLayer(ctx, area, (layer) => {
    if (o.fill.type === 'image') {
      paintImageFill(layer, images, o.fillKey, o.fill.image, o.box);
      layer.globalCompositeOperation = 'destination-in';
      paintLayer(layer, area, fillAll);
      return;
    }
    fillAll(layer);
    layer.globalCompositeOperation = 'source-in';
    layer.fillStyle = fillStyle(layer, o.fill, o.box) ?? 'transparent';
    layer.fillRect(area.x, area.y, area.width, area.height);
  });
  if (o.stroke.width <= 0) return;
  paintLayer(ctx, area, (layer) => {
    layer.lineJoin = 'round';
    layer.lineCap = 'round';
    layer.strokeStyle = o.stroke.color;
    layer.lineWidth = o.stroke.width * 2;
    layer.setLineDash(o.stroke.dash);
    layer.beginPath();
    for (const p of o.paths) tracePath(layer, p);
    layer.stroke();
    layer.globalCompositeOperation = 'destination-out';
    fillAll(layer);
  });
}

/** The body and tail outlines of a balloon, in its unrotated frame. */
export function balloonPaths(e: BalloonElement): Path[] {
  return [balloonBody(e), ...balloonTails(e)];
}

/** Draws a balloon's body and tails (not its text) in its unrotated frame (page mm). */
export function drawBalloonShape(ctx: CanvasRenderingContext2D, e: BalloonElement, images?: ImageResolver) {
  drawOutline(
    ctx,
    {
      paths: balloonPaths(e),
      fill: e.fill,
      stroke: e.stroke,
      shadow: e.shadow,
      box: { x: e.x, y: e.y, width: e.width, height: e.height },
      fillKey: e.id,
    },
    images,
  );
}

/**
 * Draws the bridge from a balloon to the one it links to, on the page. It is
 * drawn above both balloons, covering their outlines where it joins them.
 */
export function drawBalloonBridge(ctx: CanvasRenderingContext2D, from: BalloonElement, to: BalloonElement) {
  if (!from.link) return;
  const overlap = from.stroke.width * 1.5 + 0.4;
  const bridge = balloonBridge(from, to, from.link.width, overlap);
  if (!bridge) return;
  ctx.save();
  const style = fillStyle(ctx, from.fill, { x: from.x, y: from.y, width: from.width, height: from.height });
  ctx.beginPath();
  tracePath(ctx, bridge.fill);
  ctx.fillStyle = style ?? (from.fill.type === 'image' ? IMAGE_PLACEHOLDER : '#ffffff');
  if (from.fill.type !== 'none') ctx.fill();
  if (from.stroke.width > 0) {
    ctx.beginPath();
    tracePath(ctx, bridge.sides);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = from.stroke.color;
    ctx.lineWidth = from.stroke.width;
    ctx.setLineDash(from.stroke.dash);
    ctx.stroke();
  }
  ctx.restore();
}
