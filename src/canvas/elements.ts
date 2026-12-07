import Konva from 'konva';
import { burstPoints, floatingImageFrame, maskRegions } from '@core/geometry';
import { layoutBoxText, type TextLayout } from '@core/text';
import type {
  AutoFit,
  BalloonElement,
  Element,
  Fill,
  ImageElement,
  Point,
  ShapeElement,
  Stroke,
  TextElement,
  TextStyle,
} from '@core/model';

import { IMAGE_PLACEHOLDER, nativeContext, paintImageFill, type ImageResolver } from './images';
import { drawTextLayout } from './text';

export function fillColor(fill: Fill): string | undefined {
  if (fill.type === 'color') return fill.color;
  if (fill.type === 'gradient') return fill.from;
  if (fill.type === 'image') return IMAGE_PLACEHOLDER;
  return undefined;
}

/** Konva fill settings for a fill inside a box (gradients run across the box at their angle). */
export function fillProps(fill: Fill, box: { x: number; y: number; width: number; height: number }) {
  if (fill.type !== 'gradient') return { fill: fillColor(fill) };
  const a = (fill.angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const half = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return {
    fillPriority: 'linear-gradient',
    fillLinearGradientStartPoint: { x: cx - dx * half, y: cy - dy * half },
    fillLinearGradientEndPoint: { x: cx + dx * half, y: cy + dy * half },
    fillLinearGradientColorStops: [0, fill.from, 1, fill.to],
  } satisfies Konva.ShapeConfig;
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
      group.add(textShape(e.text, e.style, e, e.autoFit));
      break;
    case 'balloon':
      for (const node of balloonNodes(e)) group.add(node);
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

/** Simple balloon shapes. Phase 6 replaces these with merged outlines and smart tails. */
function balloonNodes(e: BalloonElement): (Konva.Shape | Konva.Group)[] {
  const cx = e.x + e.width / 2;
  const cy = e.y + e.height / 2;
  const fill = fillColor(e.fill);
  const stroke = strokeProps(e.stroke);
  const nodes: (Konva.Shape | Konva.Group)[] = [];

  for (const tail of e.tails) {
    const dx = tail.tip.x - cx;
    const dy = tail.tip.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const reach = Math.min(e.width, e.height) * 0.35;
    const bx = cx + ux * reach;
    const by = cy + uy * reach;
    const half = tail.baseWidth / 2;
    if (e.kind === 'thought') {
      for (let i = 1; i <= 3; i++) {
        const t = 0.45 + i * 0.17;
        nodes.push(
          new Konva.Circle({
            x: cx + dx * t,
            y: cy + dy * t,
            radius: Math.max(0.6, half * (1 - i * 0.22)),
            fill,
            ...stroke,
          }),
        );
      }
    } else {
      nodes.push(
        new Konva.Line({
          points: [bx - uy * half, by + ux * half, tail.tip.x, tail.tip.y, bx + uy * half, by - ux * half],
          closed: true,
          fill,
          ...stroke,
        }),
      );
    }
  }

  const body: Konva.ShapeConfig = { fill, ...stroke };
  switch (e.kind) {
    case 'speechRect':
    case 'caption':
      nodes.push(
        new Konva.Rect({
          ...body,
          x: e.x,
          y: e.y,
          width: e.width,
          height: e.height,
          cornerRadius: e.kind === 'caption' ? 0 : Math.min(e.width, e.height) * 0.2,
        }),
      );
      break;
    case 'thought':
      nodes.push(cloud(e, body));
      break;
    case 'shout':
      nodes.push(burst(e, body));
      break;
    default:
      nodes.push(
        new Konva.Ellipse({
          ...body,
          x: cx,
          y: cy,
          radiusX: e.width / 2,
          radiusY: e.height / 2,
          dash: e.kind === 'whisper' ? [1.2, 0.8] : body.dash,
        }),
      );
  }

  const pad = e.padding;
  nodes.push(
    textShape(e.text, e.style, {
      x: e.x + pad,
      y: e.y + pad,
      width: Math.max(0, e.width - pad * 2),
      height: Math.max(0, e.height - pad * 2),
    }),
  );
  return nodes;
}

function cloud(e: BalloonElement, config: Konva.ShapeConfig): Konva.Shape {
  const cx = e.x + e.width / 2;
  const cy = e.y + e.height / 2;
  const rx = e.width / 2;
  const ry = e.height / 2;
  const bumps = 12;
  return new Konva.Shape({
    ...config,
    sceneFunc(ctx, shape) {
      ctx.beginPath();
      for (let i = 0; i < bumps; i++) {
        const a0 = (i / bumps) * Math.PI * 2;
        const a1 = ((i + 1) / bumps) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        const p0 = { x: cx + Math.cos(a0) * rx * 0.88, y: cy + Math.sin(a0) * ry * 0.88 };
        const p1 = { x: cx + Math.cos(a1) * rx * 0.88, y: cy + Math.sin(a1) * ry * 0.88 };
        const c = { x: cx + Math.cos(am) * rx * 1.12, y: cy + Math.sin(am) * ry * 1.12 };
        if (i === 0) ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(c.x, c.y, p1.x, p1.y);
      }
      ctx.closePath();
      ctx.fillStrokeShape(shape);
    },
  });
}

function burst(e: BalloonElement, config: Konva.ShapeConfig): Konva.Line {
  const cx = e.x + e.width / 2;
  const cy = e.y + e.height / 2;
  const spikes = 14;
  const points: number[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 1 : 0.78;
    points.push(cx + (Math.cos(a) * e.width * r) / 2, cy + (Math.sin(a) * e.height * r) / 2);
  }
  return new Konva.Line({ ...config, points, closed: true });
}

/**
 * Traces a closed polygon with rounded corners. The radius is limited at each
 * corner to half the shorter neighbouring side.
 */
export function tracePolygon(
  ctx: Konva.Context,
  points: readonly { x: number; y: number }[],
  radius: number,
) {
  const n = points.length;
  if (n < 3) return;
  ctx.beginPath();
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
