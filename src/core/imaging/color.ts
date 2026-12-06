/** An sRGB color with channels in 0..1. */
export type RGB = [number, number, number];

/** Rec. 709 luma weights. */
export const LUMA = [0.2126, 0.7152, 0.0722] as const;

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const luma = (c: readonly number[]) => c[0]! * LUMA[0] + c[1]! * LUMA[1] + c[2]! * LUMA[2];

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export const srgb2lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const lin2srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function rgb2hsv([r, g, b]: RGB): RGB {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, max > 0 ? d / max : 0, max];
}

/** Hue in 0..1 (wraps), saturation and value in 0..1. */
export function hsv2rgb([h, s, v]: RGB): RGB {
  const k = (n: number) => {
    const t = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(t, 4 - t, 1));
  };
  return [k(5), k(3), k(1)];
}

/** Hue in 0..1, saturation and lightness in 0..1. */
export function hsl2rgb([h, s, l]: RGB): RGB {
  const a = s * Math.min(l, 1 - l);
  const k = (n: number) => {
    const t = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(t - 3, 9 - t, 1));
  };
  return [k(0), k(8), k(4)];
}

/** sRGB (0..1) to OKLab: L in 0..1, a and b roughly -0.4..0.4. */
export function rgbToOklab([r, g, b]: RGB): RGB {
  const lr = srgb2lin(r);
  const lg = srgb2lin(g);
  const lb = srgb2lin(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToRgb([L, A, B]: RGB): RGB {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const lin: RGB = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((v) => lin2srgb(clamp01(v))) as RGB;
}

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return `#${[r, g, b]
    .map((v) =>
      Math.round(clamp01(v) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}
