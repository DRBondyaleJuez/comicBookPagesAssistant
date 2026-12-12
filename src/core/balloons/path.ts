import type { Point } from '../model';

/** A drawing command, like an SVG path segment (absolute coordinates, mm). */
export type PathCommand =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number }
  | { op: 'Q'; cx: number; cy: number; x: number; y: number }
  | { op: 'C'; c1x: number; c1y: number; c2x: number; c2y: number; x: number; y: number }
  | { op: 'Z' };

export type Path = PathCommand[];

/** Anything with the canvas path methods (CanvasRenderingContext2D, Path2D, Konva.Context). */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}

/** Replays a path onto a canvas context (without beginPath, so paths can be combined). */
export function tracePath(sink: PathSink, path: Path): void {
  for (const c of path) {
    if (c.op === 'M') sink.moveTo(c.x, c.y);
    else if (c.op === 'L') sink.lineTo(c.x, c.y);
    else if (c.op === 'Q') sink.quadraticCurveTo(c.cx, c.cy, c.x, c.y);
    else if (c.op === 'C') sink.bezierCurveTo(c.c1x, c.c1y, c.c2x, c.c2y, c.x, c.y);
    else sink.closePath();
  }
}

const r = (v: number) => Math.round(v * 1000) / 1000;

/** The path as SVG path data. */
export function pathToSvg(path: Path): string {
  return path
    .map((c) => {
      switch (c.op) {
        case 'M':
        case 'L':
          return `${c.op}${r(c.x)} ${r(c.y)}`;
        case 'Q':
          return `Q${r(c.cx)} ${r(c.cy)} ${r(c.x)} ${r(c.y)}`;
        case 'C':
          return `C${r(c.c1x)} ${r(c.c1y)} ${r(c.c2x)} ${r(c.c2y)} ${r(c.x)} ${r(c.y)}`;
        default:
          return 'Z';
      }
    })
    .join('');
}

/** A closed polygon through the points. */
export function polygonPath(points: readonly Point[]): Path {
  if (!points.length) return [];
  return [
    { op: 'M', x: points[0]!.x, y: points[0]!.y },
    ...points.slice(1).map((p): PathCommand => ({ op: 'L', x: p.x, y: p.y })),
    { op: 'Z' },
  ];
}

const KAPPA = 0.5522847498;

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): Path {
  const ox = rx * KAPPA;
  const oy = ry * KAPPA;
  return [
    { op: 'M', x: cx - rx, y: cy },
    { op: 'C', c1x: cx - rx, c1y: cy - oy, c2x: cx - ox, c2y: cy - ry, x: cx, y: cy - ry },
    { op: 'C', c1x: cx + ox, c1y: cy - ry, c2x: cx + rx, c2y: cy - oy, x: cx + rx, y: cy },
    { op: 'C', c1x: cx + rx, c1y: cy + oy, c2x: cx + ox, c2y: cy + ry, x: cx, y: cy + ry },
    { op: 'C', c1x: cx - ox, c1y: cy + ry, c2x: cx - rx, c2y: cy + oy, x: cx - rx, y: cy },
    { op: 'Z' },
  ];
}

/** A rectangle with rounded corners (radius limited to half the shorter side). */
export function roundRectPath(x: number, y: number, w: number, h: number, radius: number): Path {
  const rr = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (rr <= 0) {
    return polygonPath([
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ]);
  }
  const k = rr * (1 - KAPPA);
  return [
    { op: 'M', x: x + rr, y },
    { op: 'L', x: x + w - rr, y },
    { op: 'C', c1x: x + w - k, c1y: y, c2x: x + w, c2y: y + k, x: x + w, y: y + rr },
    { op: 'L', x: x + w, y: y + h - rr },
    { op: 'C', c1x: x + w, c1y: y + h - k, c2x: x + w - k, c2y: y + h, x: x + w - rr, y: y + h },
    { op: 'L', x: x + rr, y: y + h },
    { op: 'C', c1x: x + k, c1y: y + h, c2x: x, c2y: y + h - k, x, y: y + h - rr },
    { op: 'L', x, y: y + rr },
    { op: 'C', c1x: x, c1y: y + k, c2x: x + k, c2y: y, x: x + rr, y },
    { op: 'Z' },
  ];
}
