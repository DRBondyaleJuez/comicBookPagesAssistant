import Konva from 'konva';
import { burstPoints, floatingImageFrame, maskRegions } from '@core/geometry';
import { balloonTextArea, tracePath } from '@core/balloons';
import { fillSampleColor } from '@core/fill';
import { layoutBoxText, type TextLayout } from '@core/text';
import type {
  AutoFit,
  BalloonElement,
  Element,
  SfxElement,
  Fill,
  ImageElement,
  Point,
  Rect,
  ShapeElement,
  Stroke,
  TextElement,
  TextStyle,
} from '@core/model';

import { IMAGE_PLACEHOLDER, nativeContext, paintImageFill, type ImageResolver } from './images';
import { drawTextLayout } from './text';
import { balloonPaths, drawBalloonShape } from './balloons';
import { drawSfx } from './sfx';
import { fxNode, toneFillProps } from './fx';
import { gradientProps } from './gradient';

/** One color standing for a fill, for swatches; undefined when there is none. */
export function fillColor(fill: Fill): string | undefined {
  if (fill.type === 'image') return IMAGE_PLACEHOLDER;
  return fillSampleColor(fill) ?? undefined;
}

/** Konva fill settings for a fill inside a box. */
export function fillProps(fill: Fill, box: Rect): Konva.ShapeConfig {
  if (fill.type === 'tone') return toneFillProps(fill.tone);
  if (fill.type === 'gradient') return gradientProps(fill, box);
  return { fill: fillColor(fill) };
}

/** Page context some elements need to draw themselves. */
export interface ElementLook {
  /** Gutter width (mm), for knockout outlines. */
  gutter: number;
  /** Page color, for knockout outlines. */
  paper: string;
  /** Decoded images for image fills; without it they draw as placeholders. */
  images?: ImageResolver;
}

export const DEFAULT_LOOK: ElementLook = { gutter: 3, paper: '#ffffff' };

function strokeProps(stroke: Stroke): Partial<Konva.ShapeConfig> {
  if (stroke.width <= 0) return { strokeEnabled: false };
  return {
    stroke: stroke.color,
    strokeWidth: stroke.width,
    dash: stroke.dash.length ? stroke.dash : undefined,
  };
}

/**
 * Builds the Konva node for an element. Every element is a group whose offset
 * is its center, so child shapes use page coordinates and rotation happens
 * around the center.
 */
export function buildElement(e: Element, look: ElementLook = DEFAULT_LOOK): Konva.Group {
  const cx = e.x + e.width / 2;
  const cy = e.y + e.height / 2;
  const group = new Konva.Group({
    id: e.id,
    name: 'element',
    x: cx,
    y: cy,
    offsetX: cx,
    offsetY: cy,
    rotation: e.rotation,
    opacity: e.opacity,
    visible: e.visible,
  });
  switch (e.type) {
    case 'shape':
      for (const node of shapeNodes(e, look)) group.add(node);
      break;
    case 'image':
      group.add(imageNode(e, look));
      break;
    case 'text':
      if (e.fill.type !== 'none') group.add(textBackground(e, look));
      group.add(textShape(e.text, e.style, e, e.autoFit));
      break;
    case 'balloon':
      for (const node of balloonNodes(e, look)) group.add(node);
      break;
    case 'sfx':
      group.add(sfxNode(e, look));
      break;
    case 'fx':
      group.add(fxNode(e));
      break;
    case 'group':
      for (const child of e.children) group.add(buildElement(child, look));
      break;
  }
  return group;
}

/** The visible area of a floating image: its box, or its mask regions. */
function traceImageArea(ctx: CanvasRenderingContext2D, e: ImageElement) {
  ctx.beginPath();
  if (!e.mask) {
    ctx.rect(e.x, e.y, e.width, e.height);
    return;
  }
  const trace = (poly: Point[]) => {
    poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  };
  maskRegions(e, e.mask).forEach(trace);
}

/**
 * A floating image: stretched to its box (its fill transform applies inside
 * the box), clipped to the box and to its break-out mask, with its blend mode
 * mixing into everything drawn below it.
 */
function imageNode(e: ImageElement, look: ElementLook): Konva.Shape {
  // Like shapes, the node sits at the box with its size and draws relative to it.
  const box = { x: e.x, y: e.y, width: e.width, height: e.height };
  const local = { ...e, x: 0, y: 0 };
  return new Konva.Shape({
    ...box,
    sceneFunc(ctx) {
      const native = nativeContext(ctx as unknown as { _context: unknown });
      const asset = look.images?.asset(e.image.assetId);
      const frame = floatingImageFrame({ ...box, x: 0, y: 0 }, asset ?? box);
      native.save();
      native.beginPath();
      native.rect(0, 0, e.width, e.height);
      native.clip();
      if (e.mask) {
        traceImageArea(native, local);
        native.clip('nonzero');
      }
      const cy = e.height / 2;
      native.translate(0, cy);
      native.scale(1, e.height / frame.height);
      native.translate(0, -cy);
      paintImageFill(native, look.images, e.id, e.image, frame);
      native.restore();
    },
    // Clicks on erased parts go through to whatever is below.
    hitFunc(ctx, shape) {
      const native = nativeContext(ctx as unknown as { _context: unknown });
      native.save();
      native.beginPath();
      native.rect(0, 0, e.width, e.height);
      native.clip();
      traceImageArea(native, local);
      ctx.fillShape(shape);
      native.restore();
    },
  });
}

const KAPPA = 0.5522847498;

/** Traces a shape's outline (in page mm, before rotation). */
export function traceShape(ctx: Konva.Context, e: ShapeElement) {
  const { x, y, width: w, height: h } = e;
  const at = (q: { x: number; y: number }) => [x + q.x * w, y + q.y * h] as const;
  ctx.beginPath();
  if (e.shape === 'ellipse') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w / 2;
    const ry = h / 2;
    const ox = rx * KAPPA;
    const oy = ry * KAPPA;
    ctx.moveTo(cx - rx, cy);
    ctx.bezierCurveTo(cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry);
    ctx.bezierCurveTo(cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy);
    ctx.bezierCurveTo(cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry);
    ctx.bezierCurveTo(cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy);
    ctx.closePath();
    return;
  }
  const points = e.shape === 'star' && e.burst ? burstPoints(e.burst, e.id) : e.points;
  if (e.shape === 'rect' || points.length < 2) {
    const r = Math.min(e.cornerRadius, w / 2, h / 2);
    if (r <= 0) {
      ctx.rect(x, y, w, h);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    return;
  }
  const curves = e.shape === 'path' ? e.curves : [];
  const closed = e.shape !== 'path' || e.closed;
  ctx.moveTo(...at(points[0]!));
  const n = points.length;
  for (let i = 1; i <= (closed ? n : n - 1); i++) {
    const from = points[i - 1]!;
    const to = points[i % n]!;
    const out = curves[i - 1]?.out;
    const inn = curves[i % n]?.in;
    if (out || inn) ctx.bezierCurveTo(...at(out ?? from), ...at(inn ?? to), ...at(to));
    else ctx.lineTo(...at(to));
  }
  if (closed) ctx.closePath();
}

function shapeNodes(e: ShapeElement, look: ElementLook): Konva.Shape[] {
  const blend = e.blendMode === 'normal' ? 'source-over' : e.blendMode;
  // Nodes sit at the box with its size (so Konva knows their bounds for the
  // transformer) and trace the outline relative to it.
  const box = { x: e.x, y: e.y, width: e.width, height: e.height };
  const local = { ...e, x: 0, y: 0 };
  const nodes: Konva.Shape[] = [];
  if (e.knockout && look.gutter > 0) {
    nodes.push(
      new Konva.Shape({
        name: 'knockout',
        ...box,
        listening: false,
        stroke: look.paper,
        strokeWidth: Math.max(e.stroke.width, 0) + look.gutter * 2,
        lineJoin: 'round',
        sceneFunc(ctx, shape) {
          traceShape(ctx, local);
          ctx.strokeShape(shape);
        },
      }),
    );
  }
  const image = e.fill.type === 'image' ? e.fill.image : null;
  nodes.push(
    new Konva.Shape({
      ...box,
      ...fillProps(e.fill, local),
      ...strokeProps(e.stroke),
      // Thin outlines (open paths especially) stay easy to click.
      hitStrokeWidth: Math.max(e.stroke.width, 4),
      lineJoin: 'round',
      globalCompositeOperation: blend as GlobalCompositeOperation,
      ...(e.shadow && {
        shadowColor: e.shadow.color,
        shadowOpacity: e.shadow.opacity,
        shadowBlur: e.shadow.blur,
        shadowOffset: { x: e.shadow.offsetX, y: e.shadow.offsetY },
        shadowForStrokeEnabled: false,
      }),
      sceneFunc(ctx, shape) {
        traceShape(ctx, local);
        if (!image) {
          ctx.fillStrokeShape(shape);
          return;
        }
        // Image fills draw clipped to the outline, then the stroke on top.
        const native = nativeContext(ctx as unknown as { _context: unknown });
        native.save();
        native.clip();
        paintImageFill(native, look.images, e.id, image, { x: 0, y: 0, width: e.width, height: e.height });
        native.restore();
        traceShape(ctx, local);
        ctx.strokeShape(shape);
      },
      // The hit area is the outline, never the image's pixels.
      hitFunc(ctx, shape) {
        traceShape(ctx, local);
        ctx.fillStrokeShape(shape);
      },
    }),
  );
  return nodes;
}

/** The background behind a text box. Clicks land on the text's own hit area above it. */
function textBackground(e: TextElement, look: ElementLook): Konva.Shape {
  const box = { x: 0, y: 0, width: e.width, height: e.height };
  const image = e.fill.type === 'image' ? e.fill.image : null;
  return new Konva.Shape({
    ...box,
    x: e.x,
    y: e.y,
    name: 'text-background',
    listening: false,
    ...(image ? {} : fillProps(e.fill, box)),
    sceneFunc(ctx, shape) {
      if (image) {
        const native = nativeContext(ctx as unknown as { _context: unknown });
        native.save();
        native.beginPath();
        native.rect(0, 0, e.width, e.height);
        native.clip();
        paintImageFill(native, look.images, e.id, image, box);
        native.restore();
        return;
      }
      ctx.beginPath();
      ctx.rect(0, 0, e.width, e.height);
      ctx.closePath();
      ctx.fillShape(shape);
    },
  });
}

/**
 * A text block in a box (page mm, before rotation), laid out with the core
 * text engine so wrapping and auto-fit match what the commands computed.
 * The hit area is the whole box.
 */
export function textShape(
  text: string,
  style: TextStyle,
  box: { x: number; y: number; width: number; height: number },
  autoFit: AutoFit = 'none',
): Konva.Shape {
  let layout: TextLayout | null = null;
  const { x, y, width, height } = box;
  return new Konva.Shape({
    name: 'text-content',
    x,
    y,
    width,
    height,
    // Never painted (sceneFunc draws the text); it makes the box clickable.
    fill: '#000000',
    sceneFunc(ctx) {
      layout ??= layoutBoxText(text, style, { width, height }, autoFit);
      drawTextLayout(nativeContext(ctx as unknown as { _context: unknown }), layout, style);
    },
    hitFunc(ctx, shape) {
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.closePath();
      ctx.fillShape(shape);
    },
  });
}

/**
 * A balloon: one shape for the merged body and tails, then its text in the
 * body's text area. The shape node covers the box (so selection bounds are
 * the body's) but draws and hit-tests the tails outside it too.
 */
function balloonNodes(e: BalloonElement, look: ElementLook): Konva.Shape[] {
  const box = { x: e.x, y: e.y, width: e.width, height: e.height };
  const paths = balloonPaths(e);
  const body = new Konva.Shape({
    ...box,
    name: 'balloon-body',
    sceneFunc(ctx) {
      const native = nativeContext(ctx as unknown as { _context: unknown });
      native.save();
      native.translate(-e.x, -e.y);
      drawBalloonShape(native, e, look.images);
      native.restore();
    },
    hitFunc(ctx, shape) {
      ctx.save();
      ctx.translate(-e.x, -e.y);
      for (const p of paths) {
        ctx.beginPath();
        tracePath(ctx, p);
        ctx.closePath();
        ctx.fillShape(shape);
      }
      ctx.restore();
    },
    fill: '#000000',
  });
  return [body, textShape(e.text, e.style, balloonTextArea(e), 'shrinkText')];
}

/** SFX lettering: drawn from glyph outlines; the whole box is clickable. */
function sfxNode(e: SfxElement, look: ElementLook): Konva.Shape {
  const { x, y, width, height } = e;
  return new Konva.Shape({
    name: 'sfx-letters',
    x,
    y,
    width,
    height,
    fill: '#000000',
    sceneFunc(ctx) {
      drawSfx(nativeContext(ctx as unknown as { _context: unknown }), e, look.images);
    },
    hitFunc(ctx, shape) {
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.closePath();
      ctx.fillShape(shape);
    },
  });
}

/**
 * Traces a closed polygon with rounded corners. The radius is limited at each
 * corner to half the shorter neighbouring side.
 */
export function tracePolygon(
  ctx: Konva.Context,
  points: readonly { x: number; y: number }[],
  radius: number,
  /** Start a new path (false adds the outline to the current one). */
  begin = true,
) {
  const n = points.length;
  if (n < 3) return;
  if (begin) ctx.beginPath();
  if (radius <= 0) {
    ctx.moveTo(points[0]!.x, points[0]!.y);
    for (let i = 1; i < n; i++) ctx.lineTo(points[i]!.x, points[i]!.y);
    ctx.closePath();
    return;
  }
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const start = mid(points[n - 1]!, points[0]!);
  ctx.moveTo(start.x, start.y);
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]!;
    const p = points[i]!;
    const next = points[(i + 1) % n]!;
    const r = Math.min(
      radius,
      Math.hypot(p.x - prev.x, p.y - prev.y) / 2,
      Math.hypot(next.x - p.x, next.y - p.y) / 2,
    );
    ctx.arcTo(p.x, p.y, next.x, next.y, r);
  }
  ctx.closePath();
}

export type { TextElement };
