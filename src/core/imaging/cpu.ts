import type { Adjustment } from '../model';
import {
  KEY_SOFTNESS_RANGE,
  KEY_TOLERANCE_RANGE,
  activeAdjustments,
  colorKeys,
  numParam,
  strParam,
  type ColorKey,
} from './adjustments';
import {
  clamp01,
  hexToRgb,
  hsl2rgb,
  hsv2rgb,
  lin2srgb,
  luma,
  oklabToRgb,
  rgb2hsv,
  rgbToOklab,
  smoothstep,
  srgb2lin,
  type RGB,
} from './color';
import { toneDot } from '../fx/geometry';

/** Straight-alpha RGBA pixels, row by row from the top (like ImageData). */
export interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

type PixelOp = (c: RGB) => RGB;

/**
 * The per-pixel part of an adjustment, on sRGB values in 0..1. These formulas
 * are the reference the WebGL shaders reproduce.
 */
export function pixelOp(adj: Adjustment): PixelOp | null {
  const p = (k: string) => numParam(adj, k);
  switch (adj.type) {
    case 'brightness': {
      const d = p('amount') / 200;
      return ([r, g, b]) => [r + d, g + d, b + d];
    }
    case 'contrast': {
      const a = p('amount') / 100;
      const k = a < 0 ? 1 + a : 1 + 3 * a;
      return ([r, g, b]) => [(r - 0.5) * k + 0.5, (g - 0.5) * k + 0.5, (b - 0.5) * k + 0.5];
    }
    case 'exposure': {
      const m = 2 ** p('ev');
      return (c) => c.map((v) => lin2srgb(clamp01(srgb2lin(v) * m))) as RGB;
    }
    case 'saturation': {
      const s = 1 + p('amount') / 100;
      return (c) => {
        const l = luma(c);
        return c.map((v) => l + (v - l) * s) as RGB;
      };
    }
    case 'vibrance': {
      const v = p('amount') / 100;
      return (c) => {
        const l = luma(c);
        const s = 1 + v * (1 - (Math.max(...c) - Math.min(...c)));
        return c.map((x) => l + (x - l) * s) as RGB;
      };
    }
    case 'hue': {
      const shift = p('shift') / 360;
      return (c) => {
        const [h, s, v] = rgb2hsv(c);
        return hsv2rgb([h + shift - Math.floor(h + shift), s, v]);
      };
    }
    case 'temperature': {
      const t = p('temperature') / 100;
      const n = p('tint') / 100;
      return ([r, g, b]) => [r * (1 + 0.2 * t), g * (1 - 0.2 * n), b * (1 - 0.2 * t)];
    }
    case 'colorize': {
      const tint = hsl2rgb([p('hue') / 360, p('saturation') / 100, 0.5]);
      const tl = luma(tint);
      const k = p('strength') / 100;
      return (c) => {
        const d = luma(c) - tl;
        return c.map((v, i) => v + (clamp01(tint[i]! + d) - v) * k) as RGB;
      };
    }
    case 'grayscale': {
      const w = [p('red') / 100, p('green') / 100, p('blue') / 100];
      return ([r, g, b]) => {
        const l = clamp01(r * w[0]! + g * w[1]! + b * w[2]!);
        return [l, l, l];
      };
    }
    case 'invert':
      return ([r, g, b]) => [1 - r, 1 - g, 1 - b];
    case 'threshold': {
      const level = p('level') / 255;
      const w = (p('smooth') / 100) * 0.5;
      return (c) => {
        const l = luma(c);
        const v = w > 0 ? smoothstep(level - w, level + w, l) : l >= level ? 1 : 0;
        return [v, v, v];
      };
    }
    case 'posterize': {
      const n = Math.round(p('levels'));
      return (c) => c.map((v) => Math.min(Math.floor(v * n), n - 1) / (n - 1)) as RGB;
    }
    case 'levels': {
      const black = p('black') / 255;
      const range = Math.max(p('white') / 255 - black, 1 / 255);
      const inv = 1 / p('gamma');
      return (c) => c.map((v) => clamp01((v - black) / range) ** inv) as RGB;
    }
    default:
      return null;
  }
}

const q = (v: number) => Math.round(clamp01(v) * 255);

function applyPixelOp(img: PixelImage, op: PixelOp): PixelImage {
  const src = img.data;
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const c = op([src[i]! / 255, src[i + 1]! / 255, src[i + 2]! / 255]);
    out[i] = q(c[0]);
    out[i + 1] = q(c[1]);
    out[i + 2] = q(c[2]);
    out[i + 3] = src[i + 3]!;
  }
  return { ...img, data: out };
}

/** Gaussian weights for offsets 0..half, not normalized. */
export function gaussianWeights(sigma: number): number[] {
  const half = Math.ceil(3 * sigma);
  const w: number[] = [];
  for (let i = 0; i <= half; i++) w.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  return w;
}

/**
 * Separable gaussian blur on premultiplied colors (so transparent pixels
 * don't darken edges). Like the GPU, the horizontal pass is stored as 8-bit
 * premultiplied values before the vertical pass.
 */
export function gaussianBlur(img: PixelImage, sigma: number): PixelImage {
  if (sigma < 0.05) return img;
  const { width: w, height: h } = img;
  const weights = gaussianWeights(sigma);
  const half = weights.length - 1;
  const src = img.data;
  const mid = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let sum = 0;
      for (let i = -half; i <= half; i++) {
        const k = weights[Math.abs(i)]!;
        const j = (y * w + Math.min(w - 1, Math.max(0, x + i))) * 4;
        const al = src[j + 3]! / 255;
        r += (src[j]! / 255) * al * k;
        g += (src[j + 1]! / 255) * al * k;
        b += (src[j + 2]! / 255) * al * k;
        a += al * k;
        sum += k;
      }
      const o = (y * w + x) * 4;
      mid[o] = q(r / sum);
      mid[o + 1] = q(g / sum);
      mid[o + 2] = q(b / sum);
      mid[o + 3] = q(a / sum);
    }
  }
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let sum = 0;
      for (let i = -half; i <= half; i++) {
        const k = weights[Math.abs(i)]!;
        const j = (Math.min(h - 1, Math.max(0, y + i)) * w + x) * 4;
        r += (mid[j]! / 255) * k;
        g += (mid[j + 1]! / 255) * k;
        b += (mid[j + 2]! / 255) * k;
        a += (mid[j + 3]! / 255) * k;
        sum += k;
      }
      const o = (y * w + x) * 4;
      a /= sum;
      const un = a > 0 ? 1 / (a * sum) : 0;
      out[o] = q(r * un);
      out[o + 1] = q(g * un);
      out[o + 2] = q(b * un);
      out[o + 3] = q(a);
    }
  }
  return { ...img, data: out };
}

/** Unsharp mask: adds back the difference from a blurred copy where it beats the threshold. */
export function unsharpMask(img: PixelImage, amount: number, sigma: number, threshold: number): PixelImage {
  const blurred = gaussianBlur(img, sigma);
  if (blurred === img) return img;
  const src = img.data;
  const bl = blurred.data;
  const out = new Uint8ClampedArray(src.length);
  const k = amount / 100;
  const t = threshold / 255;
  for (let i = 0; i < src.length; i += 4) {
    const c: RGB = [src[i]! / 255, src[i + 1]! / 255, src[i + 2]! / 255];
    const d: RGB = [c[0] - bl[i]! / 255, c[1] - bl[i + 1]! / 255, c[2] - bl[i + 2]! / 255];
    const on = Math.abs(luma(d)) >= t ? 1 : 0;
    out[i] = q(c[0] + d[0] * k * on);
    out[i + 1] = q(c[1] + d[1] * k * on);
    out[i + 2] = q(c[2] + d[2] * k * on);
    out[i + 3] = src[i + 3]!;
  }
  return { ...img, data: out };
}

/** A color key ready for matching: OKLab color and distance thresholds. */
export interface PreparedKey {
  lab: RGB;
  /** Fully transparent up to this OKLab distance… */
  d0: number;
  /** …fading back to opaque over this much more. */
  d1: number;
  contiguous: boolean;
  seeds: number[];
}

export function prepareKeys(keys: readonly ColorKey[]): PreparedKey[] {
  return keys.map((k) => ({
    lab: rgbToOklab(hexToRgb(k.color)),
    d0: (k.tolerance / 100) * KEY_TOLERANCE_RANGE,
    d1: (k.softness / 100) * KEY_SOFTNESS_RANGE,
    contiguous: k.mode === 'contiguous',
    seeds: k.seeds,
  }));
}

/** How much of a pixel at OKLab distance `d` from a key stays visible (0..1). */
export const keyFactor = (d: number, k: Pick<PreparedKey, 'd0' | 'd1'>) =>
  k.d1 > 0 ? smoothstep(k.d0, k.d0 + k.d1, d) : d > k.d0 ? 1 : 0;

const labDistance = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function labPixels(img: PixelImage): Float32Array {
  const out = new Float32Array(img.width * img.height * 3);
  const d = img.data;
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    const lab = rgbToOklab([d[i]! / 255, d[i + 1]! / 255, d[i + 2]! / 255]);
    out[j] = lab[0];
    out[j + 1] = lab[1];
    out[j + 2] = lab[2];
  }
  return out;
}

/**
 * Regions connected to each contiguous key's seed points (4-neighbours whose
 * color is within the key's tolerance plus softness). Bit k of a pixel's
 * byte is set when it belongs to key k's region.
 */
export function keyMasks(img: PixelImage, keys: readonly PreparedKey[], lab = labPixels(img)): Uint8Array {
  const { width: w, height: h } = img;
  const mask = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  keys.forEach((k, bit) => {
    if (!k.contiguous) return;
    const flag = 1 << bit;
    const limit = k.d0 + k.d1;
    const inside = (i: number) =>
      Math.hypot(lab[i * 3]! - k.lab[0], lab[i * 3 + 1]! - k.lab[1], lab[i * 3 + 2]! - k.lab[2]) <= limit;
    let head = 0;
    let tail = 0;
    const visit = (i: number) => {
      if (mask[i]! & flag || !inside(i)) return;
      mask[i] = mask[i]! | flag;
      queue[tail++] = i;
    };
    for (let s = 0; s + 1 < k.seeds.length; s += 2) {
      const x = Math.min(w - 1, Math.max(0, Math.floor(k.seeds[s]! * w)));
      const y = Math.min(h - 1, Math.max(0, Math.floor(k.seeds[s + 1]! * h)));
      visit(y * w + x);
    }
    while (head < tail) {
      const i = queue[head++]!;
      const x = i % w;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < w * (h - 1)) visit(i + w);
    }
  });
  return mask;
}

/**
 * Makes key colors transparent, then removes the key's tint (despill, 0..1)
 * from what is left.
 */
export function keyOut(
  img: PixelImage,
  keys: readonly PreparedKey[],
  despill: number,
  masks?: Uint8Array,
): PixelImage {
  if (!keys.length) return img;
  const lab = labPixels(img);
  const mask = masks ?? (keys.some((k) => k.contiguous) ? keyMasks(img, keys, lab) : new Uint8Array(0));
  const spill = keys
    .map((k) => ({ len: Math.hypot(k.lab[1], k.lab[2]), a: k.lab[1], b: k.lab[2] }))
    .filter((k) => k.len > 0.02)
    .map((k) => [k.a / k.len, k.b / k.len] as const);
  const src = img.data;
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0, p = 0; i < src.length; i += 4, p++) {
    const c: RGB = [lab[p * 3]!, lab[p * 3 + 1]!, lab[p * 3 + 2]!];
    let f = 1;
    keys.forEach((k, bit) => {
      if (k.contiguous && !(mask[p]! & (1 << bit))) return;
      f = Math.min(f, keyFactor(labDistance(c, k.lab), k));
    });
    let rgb: RGB = [src[i]! / 255, src[i + 1]! / 255, src[i + 2]! / 255];
    if (despill > 0) {
      let a = c[1];
      let b = c[2];
      let changed = false;
      for (const [da, db] of spill) {
        const along = a * da + b * db;
        if (along > 0) {
          a -= da * along * despill;
          b -= db * along * despill;
          changed = true;
        }
      }
      if (changed) rgb = oklabToRgb([c[0], a, b]);
    }
    out[i] = q(rgb[0]);
    out[i + 1] = q(rgb[1]);
    out[i + 2] = q(rgb[2]);
    out[i + 3] = q((src[i + 3]! / 255) * f);
  }
  return { ...img, data: out };
}

/**
 * Shrinks (choke) or grows (expand) the opaque area by `n` px with a square
 * window, as two separable passes. Grown pixels take the color of their most
 * opaque neighbour.
 */
export function morphAlpha(img: PixelImage, n: number, erode: boolean): PixelImage {
  if (n < 1) return img;
  const pass = (data: Uint8ClampedArray, dx: number, dy: number) => {
    const { width: w, height: h } = img;
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        let best = o;
        let a = data[o + 3]!;
        for (let i = -n; i <= n; i++) {
          const sx = Math.min(w - 1, Math.max(0, x + dx * i));
          const sy = Math.min(h - 1, Math.max(0, y + dy * i));
          const j = (sy * w + sx) * 4;
          if (erode) a = Math.min(a, data[j + 3]!);
          else if (data[j + 3]! > data[best + 3]!) best = j;
        }
        out[o] = data[best]!;
        out[o + 1] = data[best + 1]!;
        out[o + 2] = data[best + 2]!;
        out[o + 3] = erode ? a : data[best + 3]!;
      }
    }
    return out;
  };
  return { ...img, data: pass(pass(img.data, 1, 0), 0, 1) };
}

/** "Color to transparent" at an output scale (choke radius is in asset pixels). */
export function colorToTransparent(
  img: PixelImage,
  adj: Adjustment,
  scale = 1,
  masks?: Uint8Array,
): PixelImage {
  const keyed = keyOut(img, prepareKeys(colorKeys(adj)), numParam(adj, 'despill') / 100, masks);
  const choke = numParam(adj, 'choke');
  return morphAlpha(keyed, Math.round(Math.abs(choke) * scale), choke > 0);
}

/** Selective color settings, ready for the per-pixel math (shared with the GPU pass). */
export interface PreparedSelective {
  /** Target color (sRGB 0..1) and its hue (0..1), HSV saturation and HSL lightness. */
  target: RGB;
  hue: number;
  sat: number;
  light: number;
  /** Half-widths and soft edges, in hue turns and 0..1 units. */
  hueRange: number;
  hueSoft: number;
  satTol: number;
  lightTol: number;
  soft: number;
  /** 0 = color splash, 1 = mono tint, 2 = isolate. */
  mode: number;
  amount: number;
  /** Contrast gain for the desaturated part (color splash). */
  contrast: number;
  /** Isolate: the color the rest becomes, or transparent. */
  fill: RGB;
  transparent: boolean;
}

const SELECTIVE_MODES = ['splash', 'mono', 'isolate'];

export function prepareSelective(adj: Adjustment): PreparedSelective {
  const p = (k: string) => numParam(adj, k);
  const target = hexToRgb(strParam(adj, 'color'));
  const [hue, sat] = rgb2hsv(target);
  const falloff = p('falloff') / 100;
  const isolate = strParam(adj, 'isolate');
  return {
    target,
    hue,
    sat,
    light: (Math.max(...target) + Math.min(...target)) / 2,
    hueRange: p('hueRange') / 360,
    hueSoft: (falloff * 60) / 360,
    satTol: p('saturation') / 100,
    lightTol: p('lightness') / 100,
    soft: falloff * 0.5,
    mode: SELECTIVE_MODES.indexOf(strParam(adj, 'mode')),
    amount: p('amount') / 100,
    contrast: 1 + (p('contrast') / 100) * 2,
    fill: isolate === 'black' ? [0, 0, 0] : [1, 1, 1],
    transparent: isolate === 'transparent',
  };
}

/** 1 inside the tolerance, fading to 0 over the soft edge. */
const band = (d: number, tol: number, soft: number) =>
  soft > 0 ? 1 - smoothstep(tol, tol + soft, d) : d <= tol ? 1 : 0;

/** How much a color belongs to the selection, 0..1. */
export function selectiveWeight(c: RGB, s: PreparedSelective): number {
  const [h, sat] = rgb2hsv(c);
  const dh0 = Math.abs(h - s.hue);
  const dh = Math.min(dh0, 1 - dh0);
  const light = (Math.max(...c) + Math.min(...c)) / 2;
  return (
    band(dh, s.hueRange, s.hueSoft) *
    band(Math.abs(sat - s.sat), s.satTol, s.soft) *
    band(Math.abs(light - s.light), s.lightTol, s.soft)
  );
}

/** "Selective color": keeps the target color and changes everything else. */
export function selectiveColor(img: PixelImage, adj: Adjustment): PixelImage {
  const s = prepareSelective(adj);
  const out = new Uint8ClampedArray(img.data);
  for (let i = 0; i < out.length; i += 4) {
    const c: RGB = [out[i]! / 255, out[i + 1]! / 255, out[i + 2]! / 255];
    const e = s.amount * (1 - selectiveWeight(c, s));
    if (e <= 0) continue;
    let m: RGB;
    if (s.mode === 0) {
      const g = clamp01((luma(c) - 0.5) * s.contrast + 0.5);
      m = [g, g, g];
    } else if (s.mode === 1) {
      const l = luma(c);
      m =
        l < 0.5
          ? (s.target.map((t) => t * l * 2) as RGB)
          : (s.target.map((t) => t + (1 - t) * (l - 0.5) * 2) as RGB);
    } else if (s.transparent) {
      out[i + 3] = q((out[i + 3]! / 255) * (1 - e));
      continue;
    } else {
      m = s.fill;
    }
    for (let k = 0; k < 3; k++) out[i + k] = q(c[k]! + (m[k]! - c[k]!) * e);
  }
  return { width: img.width, height: img.height, data: out };
}

/**
 * Ink at a point of a halftone cell for a coverage `ink` (0..1). `u`, `v` are
 * the point's offset from the cell center in cell units (-0.5..0.5); `aa` is
 * the antialiasing width in cell units. The WebGL shader mirrors this.
 */
export function halftoneInk(ink: number, u: number, v: number, lines: boolean, aa: number): number {
  if (ink <= 0) return 0;
  if (ink >= 1) return 1;
  const edge = (r: number, d: number) => {
    const w = Math.min(aa, r);
    return w > 0 ? smoothstep(r - w, r + w, d) : d < r ? 0 : 1;
  };
  if (lines) return 1 - edge(ink / 2, Math.abs(v));
  const { radius, inverted } = toneDot(ink);
  // Past the point where dots touch, paper dots shrink at the cell corners.
  if (inverted) return edge(radius, Math.hypot(0.5 - Math.abs(u), 0.5 - Math.abs(v)));
  return 1 - edge(radius, Math.hypot(u, v));
}

/** Halftone screen: dots or lines sized by darkness, in black ink or one screen per channel. */
export function halftone(img: PixelImage, adj: Adjustment, scale = 1): PixelImage {
  const size = Math.max(1, numParam(adj, 'size') * scale);
  const a = (numParam(adj, 'angle') * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const lines = strParam(adj, 'pattern') === 'lines';
  const color = strParam(adj, 'mode') === 'color';
  const aa = 0.75 / size;
  const out = new Uint8ClampedArray(img.data);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const cu = (px * cos + py * sin) / size;
      const cv = (-px * sin + py * cos) / size;
      const u = cu - Math.floor(cu) - 0.5;
      const v = cv - Math.floor(cv) - 0.5;
      const i = (y * img.width + x) * 4;
      if (color) {
        for (let k = 0; k < 3; k++)
          out[i + k] = Math.round(255 * (1 - halftoneInk(1 - img.data[i + k]! / 255, u, v, lines, aa)));
      } else {
        const l = luma([img.data[i]! / 255, img.data[i + 1]! / 255, img.data[i + 2]! / 255]);
        const g = Math.round(255 * (1 - halftoneInk(1 - l, u, v, lines, aa)));
        out[i] = out[i + 1] = out[i + 2] = g;
      }
    }
  }
  return { width: img.width, height: img.height, data: out };
}

/**
 * Applies an adjustment stack to pixels. `scale` is the image's size relative
 * to the original asset, so radii (given in asset pixels) look the same in a
 * small preview and a full-size export.
 */
export function applyAdjustments(img: PixelImage, adjustments: readonly Adjustment[], scale = 1): PixelImage {
  let out = img;
  for (const adj of activeAdjustments(adjustments)) {
    if (adj.type === 'blur') out = gaussianBlur(out, numParam(adj, 'radius') * scale);
    else if (adj.type === 'colorToTransparent') out = colorToTransparent(out, adj, scale);
    else if (adj.type === 'selectiveColor') out = selectiveColor(out, adj);
    else if (adj.type === 'halftone') out = halftone(out, adj, scale);
    else if (adj.type === 'sharpen') {
      out = unsharpMask(
        out,
        numParam(adj, 'amount'),
        numParam(adj, 'radius') * scale,
        numParam(adj, 'threshold'),
      );
    } else {
      const op = pixelOp(adj);
      if (op) out = applyPixelOp(out, op);
    }
  }
  return out;
}
