/**
 * SFX lettering geometry: glyph outlines laid out on a line, given per-letter
 * jitter, bent by a warp or set along a path, then fitted to the element box.
 * Everything here is pure so the canvas, thumbnails and exports draw the same
 * outlines.
 */
import type { Point, Rect, SfxElement, SfxWarp } from '../model';
import { seededRandom } from '../geometry/shapes';
import type { Path } from '../balloons/path';

/** One glyph of a font, in em units (y down, origin on the baseline at the left). */
export interface SfxGlyphShape {
  advance: number;
  /** The outline; null when the font's outlines are not available (the glyph is then drawn as text). */
  path: Path | null;
}

/** What SFX layout needs from a font. Metrics are in em units. */
export interface SfxFont {
  /** Height above the baseline. */
  ascender: number;
  /** Depth below the baseline (negative). */
  descender: number;
  glyph(char: string): SfxGlyphShape;
  /** Kerning between two letters, em (negative pulls them together). */
  kerning?(left: string, right: string): number;
}

/** A canvas transform (a, b, c, d, e, f): x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];

export interface SfxGlyph {
  char: string;
  /** Closed outlines in box mm (0,0 is the box's top-left); null without font outlines. */
  contours: Point[][] | null;
  /**
   * Maps the glyph's em frame (origin on the baseline at its left) into the
   * box, so it can be drawn as text at 1 em when there are no outlines. It is
   * the warp's local shape at the glyph's center.
   */
  matrix: Matrix;
}

export interface SfxGeometry {
  glyphs: SfxGlyph[];
  /** Bounds of the letters in box mm. */
  bounds: Rect;
  /** Width / height of the letters before fitting them to the box. */
  aspect: number;
}

export type SfxSpec = Pick<
  SfxElement,
  'id' | 'text' | 'width' | 'height' | 'letterSpacing' | 'warp' | 'stretch' | 'path' | 'jitter'
>;

/** Longest straight piece kept when flattening outlines, em, so warps bend straight stems. */
const MAX_STEP = 0.04;
const CURVE_STEPS = 8;

interface PlacedGlyph {
  char: string;
  /** Left of the glyph on its baseline, flat em coordinates. */
  x: number;
  baseline: number;
  advance: number;
  path: Path | null;
  /** Per-letter jitter: rotation (radians) and scale about the glyph center, and a vertical shake. */
  rotation: number;
  scale: number;
  shift: number;
}

/** Lays the text out on lines in flat em coordinates (y down, the first line's top at 0). */
function layoutLines(e: SfxSpec, font: SfxFont) {
  const lines = e.path ? [e.text.replace(/\s*\n\s*/g, ' ')] : e.text.split('\n');
  const lineHeight = font.ascender - font.descender;
  const rows = lines.map((line) => {
    const chars = Array.from(line);
    let x = 0;
    const glyphs = chars.map((char, i) => {
      if (i > 0) x += e.letterSpacing + (font.kerning?.(chars[i - 1]!, char) ?? 0);
      const shape = font.glyph(char);
      const g = { char, x, advance: shape.advance, path: shape.path };
      x += shape.advance;
      return g;
    });
    return { glyphs, width: Math.max(0, x) };
  });
  const width = Math.max(1e-3, ...rows.map((r) => r.width));
  const random = seededRandom(`${e.jitter.seed}`);
  const shake = e.warp.kind === 'shake' ? e.warp.amount : 0;
  const placed: PlacedGlyph[] = [];
  rows.forEach((row, i) => {
    const left = (width - row.width) / 2;
    const baseline = font.ascender + i * lineHeight;
    for (const g of row.glyphs) {
      // Draw the same number of values for every letter so editing one does not reshuffle the rest.
      const [r1, r2, r3, r4] = [random(), random(), random(), random()];
      if (!g.char.trim()) continue;
      placed.push({
        char: g.char,
        x: left + g.x,
        baseline,
        advance: g.advance,
        path: g.path,
        rotation: (((r1 * 2 - 1) * e.jitter.rotation + (r3 * 2 - 1) * Math.abs(shake) * 12) * Math.PI) / 180,
        scale: Math.max(0.2, 1 + (r2 * 2 - 1) * e.jitter.scale),
        shift: (r4 * 2 - 1) * shake * 0.18 * lineHeight,
      });
    }
  });
  const lastBaseline = font.ascender + (rows.length - 1) * lineHeight;
  return { glyphs: placed, width, height: Math.max(1e-3, rows.length * lineHeight), lastBaseline };
}

/** The glyph's jitter as a function of its own em coordinates → flat em coordinates. */
function glyphTransform(g: PlacedGlyph, font: SfxFont) {
  const cx = g.advance / 2;
  const cy = -(font.ascender + font.descender) / 2;
  const cos = Math.cos(g.rotation) * g.scale;
  const sin = Math.sin(g.rotation) * g.scale;
  return (p: Point): Point => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return { x: g.x + cx + dx * cos - dy * sin, y: g.baseline + cy + dx * sin + dy * cos + g.shift };
  };
}

/** Flattens a glyph path to closed polylines, mapping every point; long lines are split so warps bend them. */
function flattenGlyph(path: Path, map: (p: Point) => Point, maxStep: number): Point[][] {
  const out: Point[][] = [];
  let current: Point[] = [];
  let at: Point = { x: 0, y: 0 };
  let start: Point = at;
  const lineTo = (to: Point) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - at.x, to.y - at.y) / maxStep));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      current.push(map({ x: at.x + (to.x - at.x) * t, y: at.y + (to.y - at.y) * t }));
    }
    at = to;
  };
  const close = () => {
    if (current.length > 2) {
      if (Math.hypot(at.x - start.x, at.y - start.y) > 1e-9) lineTo(start);
      out.push(current);
    }
    current = [];
  };
  for (const c of path) {
    if (c.op === 'M') {
      close();
      at = start = { x: c.x, y: c.y };
      current = [map(at)];
    } else if (c.op === 'L') lineTo({ x: c.x, y: c.y });
    else if (c.op === 'Q') {
      for (let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS;
        const m = 1 - t;
        current.push(
          map({
            x: m * m * at.x + 2 * m * t * c.cx + t * t * c.x,
            y: m * m * at.y + 2 * m * t * c.cy + t * t * c.y,
          }),
        );
      }
      at = { x: c.x, y: c.y };
    } else if (c.op === 'C') {
      for (let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS;
        const m = 1 - t;
        current.push(
          map({
            x: m ** 3 * at.x + 3 * m * m * t * c.c1x + 3 * m * t * t * c.c2x + t ** 3 * c.x,
            y: m ** 3 * at.y + 3 * m * m * t * c.c1y + 3 * m * t * t * c.c2y + t ** 3 * c.y,
          }),
        );
      }
      at = { x: c.x, y: c.y };
    } else close();
  }
  close();
  return out;
}

/**
 * A warp preset as a map of flat coordinates (x in 0..width, y in 0..height,
 * y down) to bent ones. `baseline` is the last line's baseline, which rising
 * letters stand on. `shake` moves single letters instead (see layout).
 */
export function warpMap(
  warp: SfxWarp,
  width: number,
  height: number,
  baseline = height,
): (p: Point) => Point {
  const a = warp.amount;
  if (Math.abs(a) < 1e-4) return (p) => p;
  const mid = height / 2;
  switch (warp.kind) {
    case 'arc': {
      // The middle line becomes a circular arc a·180° long; letters stay upright to it.
      const radius = width / (a * Math.PI);
      const center = { x: width / 2, y: mid + radius };
      return (p) => {
        const phi = (p.x - width / 2) / radius;
        const r = radius + (mid - p.y);
        return { x: center.x + r * Math.sin(phi), y: center.y - r * Math.cos(phi) };
      };
    }
    case 'bulge':
      return (p) => {
        const f = 1 + a * 0.6 * Math.sin((Math.PI * p.x) / width);
        return { x: p.x, y: mid + (p.y - mid) * f };
      };
    case 'wave':
      return (p) => ({ x: p.x, y: p.y + a * height * 0.3 * Math.sin((2 * Math.PI * p.x) / width) });
    case 'rise':
      // Letters grow along the word, standing on the baseline.
      return (p) => {
        const f = Math.max(0.15, 1 + a * 0.8 * ((2 * p.x) / width - 1));
        return { x: p.x, y: baseline - (baseline - p.y) * f };
      };
    case 'perspective': {
      // A rectangle seen at an angle: the far end is smaller and compressed.
      const left = 1 - 0.6 * a;
      const right = 1 + 0.6 * a;
      return (p) => {
        const u = p.x / width;
        const x = (width * u * left) / ((1 - u) * right + u * left);
        const f = left + ((right - left) * x) / width;
        return { x, y: mid + (p.y - mid) * f };
      };
    }
    default:
      return (p) => p;
  }
}

/** The path's points in box mm, as a dense polyline with running lengths. */
function samplePath(path: NonNullable<SfxSpec['path']>, width: number, height: number) {
  const at = (q: Point): Point => ({ x: q.x * width, y: q.y * height });
  const pts: Point[] = [at(path.points[0]!)];
  for (let i = 1; i < path.points.length; i++) {
    const from = at(path.points[i - 1]!);
    const to = at(path.points[i]!);
    const out = path.curves[i - 1]?.out;
    const inn = path.curves[i]?.in;
    if (out || inn) {
      const c1 = out ? at(out) : from;
      const c2 = inn ? at(inn) : to;
      for (let s = 1; s <= 32; s++) {
        const t = s / 32;
        const m = 1 - t;
        pts.push({
          x: m ** 3 * from.x + 3 * m * m * t * c1.x + 3 * m * t * t * c2.x + t ** 3 * to.x,
          y: m ** 3 * from.y + 3 * m * m * t * c1.y + 3 * m * t * t * c2.y + t ** 3 * to.y,
        });
      }
    } else pts.push(to);
  }
  const lengths = [0];
  for (let i = 1; i < pts.length; i++) {
    lengths.push(lengths[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  }
  return { pts, lengths, total: lengths[lengths.length - 1]! };
}

/** Length of an SFX path in mm, for a box of this size. */
export function sfxPathLength(path: NonNullable<SfxSpec['path']>, width: number, height: number): number {
  return samplePath(path, width, height).total;
}

/** A point and unit direction at a distance along the sampled path (extended straight past its ends). */
function pathFrame(sampled: ReturnType<typeof samplePath>, s: number): { point: Point; dir: Point } {
  const { pts, lengths } = sampled;
  let i = 1;
  while (i < pts.length - 1 && lengths[i]! < s) i++;
  // Skip zero-length pieces so the direction is defined.
  let j = i;
  while (j < pts.length - 1 && lengths[j]! - lengths[j - 1]! < 1e-9) j++;
  const a = pts[j - 1]!;
  const b = pts[j]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const t = s - lengths[j - 1]!;
  return { point: { x: a.x + dir.x * t, y: a.y + dir.y * t }, dir };
}

function boundsOf(points: Iterable<Point>): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (minX > maxX) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** The em cell of a glyph, sampled along its edges, for bounds when there is no outline. */
function cellSamples(g: PlacedGlyph, font: SfxFont): Point[] {
  const out: Point[] = [];
  const top = -font.ascender;
  const bottom = -font.descender;
  for (let i = 0; i <= 4; i++) {
    const x = (g.advance * i) / 4;
    out.push({ x, y: top }, { x, y: bottom });
  }
  out.push({ x: 0, y: (top + bottom) / 2 }, { x: g.advance, y: (top + bottom) / 2 });
  return out;
}

/** The SFX's letters, warped or set along its path, in box mm. */
export function sfxGeometry(e: SfxSpec, font: SfxFont): SfxGeometry {
  const flat = layoutLines(e, font);
  let bend: (p: Point) => Point;
  if (e.path) {
    const sampled = samplePath(e.path, e.width, e.height);
    const startAt = e.path.start * sampled.total;
    const k = (sampled.total - startAt) / flat.width;
    const baseline = font.ascender;
    bend = (p) => {
      const { point, dir } = pathFrame(sampled, startAt + p.x * k);
      const up = (baseline - p.y) * k;
      return { x: point.x + dir.y * up, y: point.y - dir.x * up };
    };
  } else bend = warpMap(e.warp, flat.width, flat.height, flat.lastBaseline);

  const placed = flat.glyphs.map((g) => {
    const local = glyphTransform(g, font);
    const map = (p: Point) => bend(local(p));
    const contours = g.path ? flattenGlyph(g.path, map, MAX_STEP) : null;
    return { g, map, contours, samples: contours ? contours.flat() : cellSamples(g, font).map(map) };
  });

  // Fit to the box (a path already places the letters in it).
  const natural = boundsOf(placed.flatMap((p) => p.samples));
  const aspect = natural.height > 0 ? natural.width / natural.height : 1;
  let fit: (p: Point) => Point = (p) => p;
  if (!e.path && natural.width > 0 && natural.height > 0) {
    const sx = e.width / natural.width;
    const sy = e.height / natural.height;
    const s = Math.min(sx, sy);
    const fx = e.stretch ? sx : s;
    const fy = e.stretch ? sy : s;
    const ox = (e.width - natural.width * fx) / 2;
    const oy = (e.height - natural.height * fy) / 2;
    fit = (p) => ({ x: ox + (p.x - natural.x) * fx, y: oy + (p.y - natural.y) * fy });
  }

  const glyphs = placed.map(({ g, map, contours }): SfxGlyph => {
    const whole = (p: Point) => fit(map(p));
    const c = { x: g.advance / 2, y: -(font.ascender + font.descender) / 2 };
    const d = 0.05;
    const o = whole(c);
    const px = whole({ x: c.x + d, y: c.y });
    const nx = whole({ x: c.x - d, y: c.y });
    const py = whole({ x: c.x, y: c.y + d });
    const ny = whole({ x: c.x, y: c.y - d });
    const ja = (px.x - nx.x) / (2 * d);
    const jb = (px.y - nx.y) / (2 * d);
    const jc = (py.x - ny.x) / (2 * d);
    const jd = (py.y - ny.y) / (2 * d);
    return {
      char: g.char,
      contours: contours ? contours.map((poly) => poly.map(fit)) : null,
      matrix: [ja, jb, jc, jd, o.x - ja * c.x - jc * c.y, o.y - jb * c.x - jd * c.y],
    };
  });
  const bounds = boundsOf(
    glyphs.flatMap((gl, i) => (gl.contours ? gl.contours.flat() : placed[i]!.samples.map(fit))),
  );
  return { glyphs, bounds, aspect };
}

/**
 * A font for layout without outlines: letters are measured by `measure` (em)
 * and drawn as text. Used while a font's outlines load, and for fonts whose
 * files cannot be read (such as WOFF2).
 */
export function textOnlyFont(measure: (text: string) => number, ascender = 0.8, descender = -0.2): SfxFont {
  return {
    ascender,
    descender,
    glyph: (char) => ({ advance: measure(char), path: null }),
    kerning: (left, right) => measure(left + right) - measure(left) - measure(right),
  };
}
