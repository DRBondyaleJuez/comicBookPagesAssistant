import type { Adjustment } from '../model';
import { activeAdjustments, numParam } from './adjustments';
import { clamp01, hsl2rgb, hsv2rgb, lin2srgb, luma, rgb2hsv, smoothstep, srgb2lin, type RGB } from './color';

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

/**
 * Applies an adjustment stack to pixels. `scale` is the image's size relative
 * to the original asset, so radii (given in asset pixels) look the same in a
 * small preview and a full-size export.
 */
export function applyAdjustments(img: PixelImage, adjustments: readonly Adjustment[], scale = 1): PixelImage {
  let out = img;
  for (const adj of activeAdjustments(adjustments)) {
    if (adj.type === 'blur') out = gaussianBlur(out, numParam(adj, 'radius') * scale);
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
