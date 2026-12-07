/**
 * Balloon outlines as paths, in the balloon's unrotated frame (page mm). The
 * canvas, thumbnails and exports all draw from these, so a balloon looks the
 * same everywhere.
 */
import type { BalloonElement, BalloonKind, Point, Rect, Tail } from '../model';
import { pageToShapeFrame, seededRandom, shapePointToPage } from '../geometry/shapes';
import { ellipsePath, polygonPath, roundRectPath, type Path, type PathCommand } from './path';

type BalloonBox = Pick<BalloonElement, 'id' | 'kind' | 'x' | 'y' | 'width' | 'height' | 'look'>;
type BalloonFrame = BalloonBox & Pick<BalloonElement, 'rotation'>;

const TAU = Math.PI * 2;

/** Corner radius of a rounded speech balloon, as a share of its shorter side. */
const ROUND_RECT_RADIUS = 0.3;

/** Size of a narration box's tab, mm. */
export function narrationTab(box: { width: number; height: number }) {
  return { width: Math.min(box.width * 0.35, 14), height: Math.min(box.height * 0.3, 3.2) };
}

/** How far (share of the radius) cloud bumps stick out. */
function bumpDepth(depth: number) {
  return 0.08 + 0.17 * depth;
}

/** Share of the radius that burst spikes reach in from the edge. */
function spikeDepth(depth: number) {
  return 0.12 + 0.4 * depth;
}

/** Share of the radius electronic teeth reach in from the edge. */
function toothDepth(depth: number) {
  return 0.04 + 0.16 * depth;
}

/** The body outline. */
export function balloonBody(e: BalloonBox): Path {
  const { x, y, width: w, height: h } = e;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  switch (e.kind) {
    case 'speechRect':
      return roundRectPath(x, y, w, h, Math.min(w, h) * ROUND_RECT_RADIUS);
    case 'caption':
      return polygonPath([
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ]);
    case 'narration': {
      const tab = narrationTab(e);
      const top = y + tab.height;
      const slope = tab.height * 0.8;
      const left = x + Math.min(3, w * 0.08);
      return polygonPath([
        { x, y: top },
        { x: left, y: top },
        { x: left + slope, y },
        { x: left + tab.width - slope, y },
        { x: left + tab.width, y: top },
        { x: x + w, y: top },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ]);
    }
    case 'thought':
      return cloudPath(e, cx, cy, rx, ry);
    case 'shout':
      return polygonPath(burstPoints(e, cx, cy, rx, ry));
    case 'electronic':
      return polygonPath(zigzagPoints(e, cx, cy, rx, ry));
    default:
      return ellipsePath(cx, cy, rx, ry);
  }
}

/** Angles around the ellipse, evenly spaced with seeded wobble. */
function jitteredAngles(n: number, jitter: number, next: () => number, spread = 0.3) {
  const step = TAU / n;
  return Array.from(
    { length: n },
    (_, i) => -Math.PI / 2 + i * step + (next() * 2 - 1) * jitter * step * spread,
  );
}

/** A cloud: cubic bumps between points on an inner ellipse, reaching the box edge. */
function cloudPath(e: BalloonBox, cx: number, cy: number, rx: number, ry: number): Path {
  const n = Math.max(5, e.look.points);
  const next = seededRandom(`${e.id}:cloud`);
  const b = bumpDepth(e.look.depth);
  const inner = 1 - b;
  const angles = jitteredAngles(n, e.look.jitter, next);
  const heights = angles.map(() => 1 - e.look.jitter * 0.45 * next() * b * 2);
  const at = (a: number, r: number): Point => ({
    x: cx + Math.cos(a) * rx * r,
    y: cy + Math.sin(a) * ry * r,
  });
  const path: PathCommand[] = [];
  const start = at(angles[0]!, inner);
  path.push({ op: 'M', ...start });
  for (let i = 0; i < n; i++) {
    const a0 = angles[i]!;
    const a1 = i + 1 < n ? angles[i + 1]! : angles[0]! + TAU;
    const span = a1 - a0;
    // The bump peaks near the box edge: a cubic's middle is ¼ ends + ¾ controls.
    const peak = inner + (1 - inner) * heights[i]!;
    const rc = (peak - 0.25 * inner) / 0.75 + b * 0.35;
    const c1 = at(a0 + span * 0.08, rc);
    const c2 = at(a1 - span * 0.08, rc);
    const end = at(a1, inner);
    path.push({ op: 'C', c1x: c1.x, c1y: c1.y, c2x: c2.x, c2y: c2.y, x: end.x, y: end.y });
  }
  path.push({ op: 'Z' });
  return path;
}

/** A burst: spikes reaching the box edge with valleys in between. */
function burstPoints(e: BalloonBox, cx: number, cy: number, rx: number, ry: number): Point[] {
  const n = Math.max(3, e.look.points);
  const next = seededRandom(`${e.id}:burst`);
  const valley = 1 - spikeDepth(e.look.depth);
  const step = TAU / n;
  const j = e.look.jitter;
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const spike = -Math.PI / 2 + i * step + (next() * 2 - 1) * j * step * 0.3;
    const reach = 1 - j * 0.3 * next() * (1 - valley);
    out.push({ x: cx + Math.cos(spike) * rx * reach, y: cy + Math.sin(spike) * ry * reach });
    const mid = -Math.PI / 2 + (i + 0.5) * step + (next() * 2 - 1) * j * step * 0.15;
    const dip = valley * (1 + (next() * 2 - 1) * j * 0.12);
    out.push({ x: cx + Math.cos(mid) * rx * dip, y: cy + Math.sin(mid) * ry * dip });
  }
  return out;
}

/** Electronic speech: a jagged ellipse of regular teeth. */
function zigzagPoints(e: BalloonBox, cx: number, cy: number, rx: number, ry: number): Point[] {
  const n = Math.max(6, e.look.points) * 2;
  const next = seededRandom(`${e.id}:zigzag`);
  const inner = 1 - toothDepth(e.look.depth);
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * TAU) / n;
    const r = i % 2 === 0 ? 1 - e.look.jitter * 0.3 * next() * (1 - inner) : inner;
    return { x: cx + Math.cos(a) * rx * r, y: cy + Math.sin(a) * ry * r };
  });
}

/**
 * Where the text goes, in the balloon's frame: the largest box with the
 * body's proportions that keeps clear of the outline, less the padding.
 */
export function balloonTextArea(e: BalloonBox & Pick<BalloonElement, 'padding'>): Rect {
  const inset = textInset(e.kind, e.look.depth, e);
  const w = Math.max(0, e.width * inset.sx - 2 * e.padding);
  const h = Math.max(0, (e.height - inset.top - inset.bottom) * inset.sy - 2 * e.padding);
  const cx = e.x + e.width / 2;
  const cy = e.y + inset.top + (e.height - inset.top - inset.bottom) / 2;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

/**
 * The share of the body's width and height the text may use, and any band
 * at the top or bottom it must avoid (a narration tab, rounded corners).
 */
function textInset(
  kind: BalloonKind,
  depth: number,
  box: { width: number; height: number },
): { sx: number; sy: number; top: number; bottom: number } {
  const ellipse = Math.SQRT1_2;
  switch (kind) {
    case 'caption':
      return { sx: 1, sy: 1, top: 0, bottom: 0 };
    case 'narration':
      return { sx: 1, sy: 1, top: narrationTab(box).height, bottom: 0 };
    case 'speechRect': {
      // The text keeps clear of the corner arcs.
      const r = Math.min(box.width, box.height) * ROUND_RECT_RADIUS * 0.3;
      return {
        sx: 1 - (2 * r) / Math.max(box.width, 1e-6),
        sy: 1 - (2 * r) / Math.max(box.height, 1e-6),
        top: 0,
        bottom: 0,
      };
    }
    case 'thought': {
      const k = ellipse * (1 - bumpDepth(depth));
      return { sx: k, sy: k, top: 0, bottom: 0 };
    }
    case 'shout': {
      const k = ellipse * (1 - spikeDepth(depth) * 0.75);
      return { sx: k, sy: k, top: 0, bottom: 0 };
    }
    case 'electronic': {
      const k = ellipse * (1 - toothDepth(depth));
      return { sx: k, sy: k, top: 0, bottom: 0 };
    }
    default:
      return { sx: ellipse, sy: ellipse, top: 0, bottom: 0 };
  }
}

/**
 * The body size that gives a text block of `text` size its room, the inverse
 * of `balloonTextArea`.
 */
export function balloonSizeForText(
  kind: BalloonKind,
  depth: number,
  padding: number,
  text: { width: number; height: number },
): { width: number; height: number } {
  const tw = text.width + 2 * padding;
  const th = text.height + 2 * padding;
  switch (kind) {
    case 'caption':
      return { width: tw, height: th };
    case 'narration': {
      // The tab's height depends on the body height: solve h = th + min(0.3h, 3.2).
      const small = th / 0.7;
      return { width: tw, height: small * 0.3 <= 3.2 ? small : th + 3.2 };
    }
    case 'speechRect': {
      // inset r = 0.09 × shorter side on each side of each axis.
      const c = ROUND_RECT_RADIUS * 0.3 * 2;
      const m = Math.min(tw, th) / (1 - c);
      return { width: tw + c * m, height: th + c * m };
    }
    default: {
      const { sx, sy } = textInset(kind, depth, { width: 1, height: 1 });
      return { width: tw / sx, height: th / sy };
    }
  }
}

// ---------- tails ----------

/** The tail tip in the balloon's frame. */
function tipInFrame(e: BalloonFrame, tail: Tail): Point {
  return pageToShapeFrame(e, tail.tip);
}

/**
 * Distance from the center to the body edge in direction (ux, uy) on the
 * body's ellipse, which every kind roughly fills.
 */
function edgeDistance(e: BalloonBox, ux: number, uy: number) {
  const rx = Math.max(e.width / 2, 1e-6);
  const ry = Math.max(e.height / 2, 1e-6);
  return 1 / Math.sqrt((ux / rx) ** 2 + (uy / ry) ** 2);
}

/** How much a tail's bend offsets its control points, as a share of its length. */
const BEND_REACH = 0.5;

/** The axis of a tail: where its base sits inside the body, and its direction. */
function tailAxis(e: BalloonFrame, tail: Tail) {
  const cx = e.x + e.width / 2;
  const cy = e.y + e.height / 2;
  const tip = tipInFrame(e, tail);
  let dx = tip.x - cx;
  let dy = tip.y - cy;
  const d = Math.hypot(dx, dy) || 1;
  dx /= d;
  dy /= d;
  const edge = edgeDistance(e, dx, dy);
  // The base sits inside the body so the merged outline hides it.
  const inside = Math.min(edge * 0.55, Math.max(0, d - 1));
  const base = { x: cx + dx * (edge - inside), y: cy + dy * (edge - inside) };
  const edgePoint = { x: cx + dx * edge, y: cy + dy * edge };
  const length = Math.hypot(tip.x - base.x, tip.y - base.y) || 1e-6;
  const ux = (tip.x - base.x) / length;
  const uy = (tip.y - base.y) / length;
  return { base, tip, edgePoint, length, inside, u: { x: ux, y: uy }, n: { x: -uy, y: ux } };
}

/** The tail outlines (tapered curves, lightning bolts or thought bubbles), in the balloon's frame. */
export function balloonTails(e: BalloonFrame & Pick<BalloonElement, 'tails'>): Path[] {
  if (e.kind === 'caption' || e.kind === 'narration') return [];
  return e.tails.flatMap((tail, i) => {
    if (e.kind === 'thought') return thoughtTrail(e, tail, i);
    if (e.kind === 'electronic') return [boltTail(e, tail)];
    return [curvedTail(e, tail)];
  });
}

function curvedTail(e: BalloonFrame, tail: Tail): Path {
  const { base, tip, length, inside, n } = tailAxis(e, tail);
  // Widen the base by how far it sits inside the body, so the visible part tapers from baseWidth.
  const visible = Math.max(length - inside, 1e-6);
  const half = Math.min((tail.baseWidth / 2) * (length / visible), tail.baseWidth * 1.5);
  const l = { x: base.x + n.x * half, y: base.y + n.y * half };
  const r = { x: base.x - n.x * half, y: base.y - n.y * half };
  const off = tail.bend * BEND_REACH * length;
  const ctrl = (p: Point) => ({
    x: (p.x + tip.x) / 2 + n.x * off,
    y: (p.y + tip.y) / 2 + n.y * off,
  });
  const cl = ctrl(l);
  const cr = ctrl(r);
  return [
    { op: 'M', x: l.x, y: l.y },
    { op: 'Q', cx: cl.x, cy: cl.y, x: tip.x, y: tip.y },
    { op: 'Q', cx: cr.x, cy: cr.y, x: r.x, y: r.y },
    { op: 'Z' },
  ];
}

/** A lightning-bolt tail for electronic speech. */
function boltTail(e: BalloonFrame, tail: Tail): Path {
  const { base, tip, length, n, u } = tailAxis(e, tail);
  const half = tail.baseWidth / 2;
  const swing =
    Math.max(half * 1.3, length * 0.12) * (tail.bend >= 0 ? 1 : -1) * (0.6 + Math.abs(tail.bend) * 0.8);
  const along = (f: number, side: number) => ({
    x: base.x + u.x * length * f + n.x * side,
    y: base.y + u.y * length * f + n.y * side,
  });
  const steps: [number, number][] = [
    [0, 0],
    [0.45, swing],
    [0.55, -swing],
  ];
  const left = steps.map(([f, s]) => along(f, s + half * (1 - f)));
  const right = steps.map(([f, s]) => along(f, s - half * (1 - f))).reverse();
  return polygonPath([...left, tip, ...right]);
}

/** A trail of shrinking ellipses from the cloud towards the thinker. */
function thoughtTrail(e: BalloonFrame, tail: Tail, index: number): Path[] {
  const { edgePoint, tip, n } = tailAxis(e, tail);
  const dx = tip.x - edgePoint.x;
  const dy = tip.y - edgePoint.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-3) return [];
  const r0 = Math.max(0.6, tail.baseWidth / 2);
  const next = seededRandom(`${e.id}:trail:${index}`);
  return [0.22, 0.55, 0.86].map((f, i) => {
    const bow = tail.bend * BEND_REACH * length * 4 * f * (1 - f) * 0.5;
    const r = r0 * (1 - i * 0.28) * (1 + (next() - 0.5) * e.look.jitter * 0.3);
    return ellipsePath(edgePoint.x + dx * f + n.x * bow, edgePoint.y + dy * f + n.y * bow, r * 1.3, r);
  });
}

/** Where a tail's handles sit on the page: its tip and the middle of its curve. */
export function tailHandles(e: BalloonFrame & Pick<BalloonElement, 'tails'>): { tip: Point; bend: Point }[] {
  return e.tails.map((tail) => {
    const { base, tip, length, n } = tailAxis(e, tail);
    // A quadratic's midpoint is half way to its control point.
    const off = (tail.bend * BEND_REACH * length) / 2;
    const mid = { x: (base.x + tip.x) / 2 + n.x * off, y: (base.y + tip.y) / 2 + n.y * off };
    return { tip: tail.tip, bend: toPage(e, mid) };
  });
}

/** The bend that puts a tail's curve through `point` (page mm). */
export function bendForHandle(e: BalloonFrame, tail: Tail, point: Point): number {
  const { base, tip, length, n } = tailAxis(e, tail);
  const p = pageToShapeFrame(e, point);
  const mid = { x: (base.x + tip.x) / 2, y: (base.y + tip.y) / 2 };
  const off = (p.x - mid.x) * n.x + (p.y - mid.y) * n.y;
  const bend = (off * 2) / (BEND_REACH * length);
  return Math.round(Math.max(-1, Math.min(1, bend)) * 1000) / 1000;
}

/** A point in the balloon's frame on the page. */
function toPage(e: BalloonFrame, p: Point): Point {
  if (!e.rotation) return p;
  return shapePointToPage(e, {
    x: (p.x - e.x) / Math.max(e.width, 1e-9),
    y: (p.y - e.y) / Math.max(e.height, 1e-9),
  });
}

/** Where a new tail points by default: below the body, a little to one side. */
export function defaultTailTip(e: Pick<BalloonElement, 'x' | 'y' | 'width' | 'height'>, index = 0): Point {
  const side = index % 2 === 0 ? 0.3 : 0.7;
  return { x: e.x + e.width * side, y: e.y + e.height + Math.max(8, e.height * 0.6) };
}

// ---------- flattening and links ----------

/** The path as polygons (one per subpath), curves split into short segments. */
export function flattenPath(path: Path, segments = 10): Point[][] {
  const out: Point[][] = [];
  let current: Point[] = [];
  let at: Point = { x: 0, y: 0 };
  for (const c of path) {
    if (c.op === 'M') {
      if (current.length) out.push(current);
      current = [{ x: c.x, y: c.y }];
      at = { x: c.x, y: c.y };
    } else if (c.op === 'L') {
      current.push({ x: c.x, y: c.y });
      at = { x: c.x, y: c.y };
    } else if (c.op === 'Q') {
      for (let i = 1; i <= segments; i++) {
        const t = i / segments;
        const m = 1 - t;
        current.push({
          x: m * m * at.x + 2 * m * t * c.cx + t * t * c.x,
          y: m * m * at.y + 2 * m * t * c.cy + t * t * c.y,
        });
      }
      at = { x: c.x, y: c.y };
    } else if (c.op === 'C') {
      for (let i = 1; i <= segments; i++) {
        const t = i / segments;
        const m = 1 - t;
        current.push({
          x: m ** 3 * at.x + 3 * m * m * t * c.c1x + 3 * m * t * t * c.c2x + t ** 3 * c.x,
          y: m ** 3 * at.y + 3 * m * m * t * c.c1y + 3 * m * t * t * c.c2y + t ** 3 * c.y,
        });
      }
      at = { x: c.x, y: c.y };
    } else if (current.length) {
      out.push(current);
      current = [];
    }
  }
  if (current.length) out.push(current);
  return out;
}

/** The body outline on the page (rotation applied), as a polygon. */
export function balloonOutline(e: BalloonFrame): Point[] {
  const poly = flattenPath(balloonBody(e), 8)[0] ?? [];
  return e.rotation ? poly.map((p) => toPage(e, p)) : poly;
}

/** Where the ray from `from` along `dir` last leaves the polygon (distance), or null. */
function rayExit(poly: readonly Point[], from: Point, dir: Point): number | null {
  let best: number | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = dir.x * ey - dir.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / den;
    const s = ((a.x - from.x) * dir.y - (a.y - from.y) * dir.x) / den;
    if (t >= 0 && s >= 0 && s <= 1 && (best === null || t > best)) best = t;
  }
  return best;
}

export interface BalloonBridge {
  /** The band to fill: it reaches a little into both bodies to cover their outlines. */
  fill: Path;
  /** The two sides to stroke, from one body's edge to the other's. */
  sides: Path;
}

/**
 * The narrow band joining two linked balloons ("continued speech"), on the
 * page. Null when the bodies overlap too much to show one.
 */
export function balloonBridge(
  a: BalloonFrame,
  b: BalloonFrame,
  width: number,
  overlap: number,
): BalloonBridge | null {
  const ca = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const cb = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const d = Math.hypot(cb.x - ca.x, cb.y - ca.y);
  if (d < 1e-3) return null;
  const u = { x: (cb.x - ca.x) / d, y: (cb.y - ca.y) / d };
  const n = { x: -u.y, y: u.x };
  const half = Math.min(width, a.width, a.height, b.width, b.height) / 2;
  const pa = balloonOutline(a);
  const pb = balloonOutline(b);
  const back = { x: -u.x, y: -u.y };
  const side = (s: number) => {
    const fa = { x: ca.x + n.x * s, y: ca.y + n.y * s };
    const fb = { x: cb.x + n.x * s, y: cb.y + n.y * s };
    const ta = rayExit(pa, fa, u);
    const tb = rayExit(pb, fb, back);
    if (ta === null || tb === null || ta + tb >= d) return null;
    return {
      start: { x: fa.x + u.x * ta, y: fa.y + u.y * ta },
      end: { x: fb.x - u.x * tb, y: fb.y - u.y * tb },
    };
  };
  const left = side(half);
  const right = side(-half);
  if (!left || !right) return null;
  const into = (p: Point, dir: number) => ({ x: p.x - u.x * overlap * dir, y: p.y - u.y * overlap * dir });
  return {
    fill: polygonPath([into(left.start, 1), into(left.end, -1), into(right.end, -1), into(right.start, 1)]),
    sides: [
      { op: 'M', ...left.start },
      { op: 'L', ...left.end },
      { op: 'M', ...right.start },
      { op: 'L', ...right.end },
    ],
  };
}
