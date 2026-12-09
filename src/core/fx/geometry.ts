/**
 * Procedural comic effects: focus and speed lines as polygons, screentone
 * dot sizes and paper texture tiles. Pure, so the canvas, the export and the
 * tests all draw the same thing.
 */
import { seededRandom } from '../geometry/shapes';
import type { Point, Rect } from '../model';

export interface FocusLinesParams {
  /** Center, normalized to the box (0..1). */
  center: Point;
  count: number;
  /** Width of a line at its outer end, mm. */
  thickness: number;
  /** Random variation of width, length and spacing, 0..1. */
  variation: number;
  /** The clear area around the center, as a share of the box half-size (an ellipse). */
  innerRadius: number;
  seed: number;
}

export interface SpeedLinesParams {
  /** Direction of motion in degrees (0 = toward the right, clockwise). */
  angle: number;
  count: number;
  /** Width of a line at its thick end, mm. */
  thickness: number;
  variation: number;
  /** 0: even strips; 1: each line narrows to a point at its start. */
  taper: number;
  /** Share of the box each line spans along the motion, 0..1. */
  length: number;
  seed: number;
}

/**
 * Focus (radial) lines: thin wedges pointing at the center, starting at the
 * edge of the clear ellipse and running past the box corners. Clip to the box
 * when drawing.
 */
export function focusLines(box: Rect, p: FocusLinesParams): Point[][] {
  const rand = seededRandom(`focus:${p.seed}`);
  const cx = box.x + box.width * p.center.x;
  const cy = box.y + box.height * p.center.y;
  // Far enough to leave the box from any center.
  const reach = Math.hypot(box.width, box.height) * 1.5;
  const a = (box.width / 2) * p.innerRadius;
  const b = (box.height / 2) * p.innerRadius;
  const out: Point[][] = [];
  const count = Math.max(1, Math.round(p.count));
  for (let i = 0; i < count; i++) {
    const theta = ((i + (rand() - 0.5) * p.variation) / count) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const start = 1 + rand() * p.variation * 0.8;
    const tip = { x: cx + c * a * start, y: cy + s * b * start };
    const half = (p.thickness * (1 - rand() * p.variation * 0.8)) / 2;
    const far = { x: cx + c * reach, y: cy + s * reach };
    out.push([
      tip,
      { x: far.x - s * half, y: far.y + c * half },
      { x: far.x + s * half, y: far.y - c * half },
    ]);
  }
  return out;
}

/**
 * Speed (parallel) lines across the box, along the motion: thick at the end
 * the motion goes toward, narrowing toward the start with `taper`.
 */
export function speedLines(box: Rect, p: SpeedLinesParams): Point[][] {
  const rand = seededRandom(`speed:${p.seed}`);
  const t = (p.angle * Math.PI) / 180;
  const d = { x: Math.cos(t), y: Math.sin(t) };
  const n = { x: -d.y, y: d.x };
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ];
  const along = corners.map((c) => c.x * d.x + c.y * d.y);
  const across = corners.map((c) => c.x * n.x + c.y * n.y);
  const [t0, t1] = [Math.min(...along), Math.max(...along)];
  const [s0, s1] = [Math.min(...across), Math.max(...across)];
  const span = t1 - t0;
  const count = Math.max(1, Math.round(p.count));
  const out: Point[][] = [];
  for (let i = 0; i < count; i++) {
    const s = s0 + ((i + 0.5 + (rand() - 0.5) * p.variation) / count) * (s1 - s0);
    const len = span * p.length * (1 - rand() * p.variation * 0.6);
    // Lines end somewhere in the leading part of the box and trail back.
    const end = t1 - rand() * (span - len) * Math.min(1, p.variation + 0.2);
    const start = end - len;
    const w1 = (p.thickness * (1 - rand() * p.variation * 0.7)) / 2;
    const w0 = w1 * (1 - p.taper);
    const at = (tt: number, ss: number) => ({ x: d.x * tt + n.x * ss, y: d.y * tt + n.y * ss });
    out.push([at(start, s - w0), at(end, s - w1), at(end, s + w1), at(start, s + w0)]);
  }
  return out;
}

export type TonePattern = 'dots' | 'lines' | 'noise';

/**
 * Dot radius as a share of the cell side for a tone value (ink coverage,
 * 0..1). Up to ~78 % coverage the dots grow apart; past it, the cell is ink
 * with paper dots that shrink (`inverted`).
 */
export function toneDot(value: number): { radius: number; inverted: boolean } {
  const v = Math.min(1, Math.max(0, value));
  const touch = Math.PI / 4;
  if (v <= touch) return { radius: Math.sqrt(v / Math.PI), inverted: false };
  return { radius: Math.sqrt((1 - v) / Math.PI), inverted: true };
}

/** Cell side in mm for a screen ruling in lines per inch. */
export function toneCell(lpi: number): number {
  return 25.4 / Math.max(1, lpi);
}

export type TextureKind = 'paper' | 'grain' | 'canvas' | 'newsprint';

/**
 * A seamless square texture tile as 0..255 gray values (255 = no change under
 * multiply). Paper is soft fibrous noise, grain is fine speckle, canvas is a
 * weave, newsprint is speckle with faint fibers.
 */
export function textureTile(kind: TextureKind, size: number, seed: number): Uint8ClampedArray {
  const rand = seededRandom(`texture:${kind}:${seed}`);
  const out = new Uint8ClampedArray(size * size);
  // Seamless value noise: a random lattice that wraps.
  const lattice = (cells: number) => {
    const values = Array.from({ length: cells * cells }, () => rand());
    return (x: number, y: number) => {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const v = (i: number, j: number) => values[((j + cells) % cells) * cells + ((i + cells) % cells)]!;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const top = v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx;
      const bottom = v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx;
      return top * (1 - sy) + bottom * sy;
    };
  };
  const coarse = lattice(4);
  const mid = lattice(16);
  const fine = lattice(64);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dark: number;
      switch (kind) {
        case 'paper':
          dark = 0.5 * coarse(x, y) + 0.35 * mid(x, y) + 0.15 * fine(x, y);
          dark = Math.max(0, dark - 0.35) * 0.6;
          break;
        case 'grain':
          dark = rand() < 0.08 ? 0.3 + rand() * 0.5 : rand() * 0.08;
          break;
        case 'canvas': {
          const wx = Math.abs(Math.sin((x / size) * Math.PI * 24));
          const wy = Math.abs(Math.sin((y / size) * Math.PI * 24));
          dark = 0.25 * (wx * wy) + 0.12 * mid(x, y);
          break;
        }
        case 'newsprint':
          dark = 0.12 * mid(x, y) + (rand() < 0.02 ? 0.4 : 0) + 0.1 * fine(x, y);
          break;
      }
      out[y * size + x] = Math.round(255 * (1 - Math.min(1, dark)));
    }
  }
  return out;
}
