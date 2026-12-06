import Konva from 'konva';
import type {
  BalloonElement,
  Element,
  Fill,
  ShapeElement,
  Stroke,
  TextElement,
  TextStyle,
} from '@core/model';

/** Points to mm. */
export const PT_TO_MM = 25.4 / 72;
const IMAGE_PLACEHOLDER = '#b9b2a6';

export function fillColor(fill: Fill): string | undefined {
  if (fill.type === 'color') return fill.color;
  if (fill.type === 'image') return IMAGE_PLACEHOLDER;
  return undefined;
}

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
export function buildElement(e: Element): Konva.Group {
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
      group.add(shapeNode(e));
      break;
    case 'image':
      group.add(
        new Konva.Rect({ x: e.x, y: e.y, width: e.width, height: e.height, fill: IMAGE_PLACEHOLDER }),
        new Konva.Line({
          points: [e.x, e.y, e.x + e.width, e.y + e.height, e.x + e.width, e.y, e.x, e.y + e.height],
          stroke: '#ffffff',
          strokeWidth: 1,
          strokeScaleEnabled: false,
          opacity: 0.6,
        }),
      );
      break;
    case 'text':
      group.add(textNode(e.text, e.style, e.x, e.y, e.width, e.height));
      break;
    case 'balloon':
      for (const node of balloonNodes(e)) group.add(node);
      break;
    case 'group':
      for (const child of e.children) group.add(buildElement(child));
      break;
  }
  return group;
}

function shapeNode(e: ShapeElement): Konva.Shape {
  const common: Konva.ShapeConfig = { fill: fillColor(e.fill), ...strokeProps(e.stroke) };
  if (e.shape === 'ellipse') {
    return new Konva.Ellipse({
      ...common,
      x: e.x + e.width / 2,
      y: e.y + e.height / 2,
      radiusX: e.width / 2,
      radiusY: e.height / 2,
    });
  }
  if (e.shape !== 'rect' && e.points.length >= 2) {
    return new Konva.Line({
      ...common,
      points: e.points.flatMap((p) => [e.x + p.x * e.width, e.y + p.y * e.height]),
      closed: true,
    });
  }
  return new Konva.Rect({
    ...common,
    x: e.x,
    y: e.y,
    width: e.width,
    height: e.height,
    cornerRadius: e.cornerRadius,
  });
}

export function textNode(
  text: string,
  style: TextStyle,
  x: number,
  y: number,
  width: number,
  height: number,
): Konva.Text {
  let content = style.allCaps ? text.toLocaleUpperCase() : text;
  if (style.orientation === 'vertical') content = [...content].join('\n');
  return new Konva.Text({
    x,
    y,
    width,
    height,
    text: content,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize * PT_TO_MM,
    fontStyle: `${style.italic ? 'italic ' : ''}${style.fontWeight}`,
    fill: style.color,
    align: style.align,
    verticalAlign: style.verticalAlign,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    stroke: style.outline.width > 0 ? style.outline.color : undefined,
    strokeWidth: style.outline.width,
    fillAfterStrokeEnabled: true,
    wrap: 'word',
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
    textNode(
      e.text,
      e.style,
      e.x + pad,
      e.y + pad,
      Math.max(0, e.width - pad * 2),
      Math.max(0, e.height - pad * 2),
    ),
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
