import type { Adjustment, AdjustmentType } from '@core/model';
import { hsl2rgb, luma, numParam, strParam } from '@core/imaging';

/**
 * GLSL versions of the CPU reference formulas in `@core/imaging/cpu`. Pixel
 * shaders work on straight-alpha sRGB in 0..1; rows are kept top-first in
 * framebuffer space, so only the final copy to the canvas flips them.
 */

export const VERTEX = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const HEADER = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform vec4 uP0;
uniform vec4 uP1;
out vec4 outColor;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float luma(vec3 c) { return dot(c, LUMA); }
vec3 srgb2lin(vec3 v) { return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v)); }
vec3 lin2srgb(vec3 v) { return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), v)); }
vec3 rgb2hsv(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  float h = 0.0;
  if (d > 0.0) {
    if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, mx > 0.0 ? d / mx : 0.0, mx);
}
vec3 hsv2rgb(vec3 c) {
  vec3 t = mod(vec3(5.0, 3.0, 1.0) + c.x * 6.0, 6.0);
  return c.z - c.z * c.y * max(vec3(0.0), min(min(t, 4.0 - t), vec3(1.0)));
}
`;

/** The body of each pixel shader: turns `c` (rgb) into the adjusted rgb. */
const PIXEL_BODIES: Partial<Record<AdjustmentType, string>> = {
  brightness: 'c = c + uP0.x;',
  contrast: 'c = (c - 0.5) * uP0.x + 0.5;',
  exposure: 'c = lin2srgb(clamp(srgb2lin(c) * uP0.x, 0.0, 1.0));',
  saturation: 'float l = luma(c); c = l + (c - l) * uP0.x;',
  vibrance: `float l = luma(c);
    float s = 1.0 + uP0.x * (1.0 - (max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))));
    c = l + (c - l) * s;`,
  hue: 'vec3 h = rgb2hsv(c); h.x = fract(h.x + uP0.x); c = hsv2rgb(h);',
  temperature: 'c = c * uP0.xyz;',
  colorize: 'float d = luma(c) - uP0.w; c = c + (clamp(uP0.rgb + d, 0.0, 1.0) - c) * uP1.x;',
  grayscale: 'float l = clamp(dot(c, uP0.xyz), 0.0, 1.0); c = vec3(l);',
  invert: 'c = 1.0 - c;',
  threshold: `float l = luma(c);
    float v = uP0.y > 0.0 ? smoothstep(uP0.x - uP0.y, uP0.x + uP0.y, l) : step(uP0.x, l);
    c = vec3(v);`,
  posterize: 'c = min(floor(c * uP0.x), uP0.x - 1.0) / (uP0.x - 1.0);',
  levels: 'c = pow(clamp((c - uP0.x) / uP0.y, 0.0, 1.0), vec3(uP0.z));',
};

/** Uniform values (uP0, uP1) for a pixel adjustment. */
export function pixelUniforms(adj: Adjustment): number[] {
  const p = (k: string) => numParam(adj, k);
  switch (adj.type) {
    case 'brightness':
      return [p('amount') / 200];
    case 'contrast': {
      const a = p('amount') / 100;
      return [a < 0 ? 1 + a : 1 + 3 * a];
    }
    case 'exposure':
      return [2 ** p('ev')];
    case 'saturation':
      return [1 + p('amount') / 100];
    case 'vibrance':
      return [p('amount') / 100];
    case 'hue':
      return [p('shift') / 360];
    case 'temperature': {
      const t = p('temperature') / 100;
      const n = p('tint') / 100;
      return [1 + 0.2 * t, 1 - 0.2 * n, 1 - 0.2 * t];
    }
    case 'colorize': {
      const tint = hsl2rgb([p('hue') / 360, p('saturation') / 100, 0.5]);
      return [...tint, luma(tint), p('strength') / 100];
    }
    case 'grayscale':
      return [p('red') / 100, p('green') / 100, p('blue') / 100];
    case 'threshold':
      return [p('level') / 255, (p('smooth') / 100) * 0.5];
    case 'posterize':
      return [Math.round(p('levels'))];
    case 'levels': {
      const black = p('black') / 255;
      return [black, Math.max(p('white') / 255 - black, 1 / 255), 1 / p('gamma')];
    }
    default:
      return [];
  }
}

export const hasPixelShader = (type: AdjustmentType) => type in PIXEL_BODIES;

export function pixelShader(type: AdjustmentType): string {
  return `${HEADER}
void main() {
  vec4 src = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  vec3 c = src.rgb;
  ${PIXEL_BODIES[type]}
  outColor = vec4(clamp(c, 0.0, 1.0), src.a);
}`;
}

/** Horizontal gaussian pass: straight alpha in, premultiplied average out. uP0 = (sigma, half). */
export const BLUR_H = `${HEADER}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int w = textureSize(uTex, 0).x;
  int half_ = int(uP0.y);
  vec4 acc = vec4(0.0);
  float sum = 0.0;
  for (int i = -half_; i <= half_; i++) {
    float k = exp(-float(i * i) / (2.0 * uP0.x * uP0.x));
    vec4 s = texelFetch(uTex, ivec2(clamp(p.x + i, 0, w - 1), p.y), 0);
    acc += vec4(s.rgb * s.a, s.a) * k;
    sum += k;
  }
  outColor = clamp(acc / sum, 0.0, 1.0);
}`;

/** Vertical gaussian pass: premultiplied in, straight alpha out. */
export const BLUR_V = `${HEADER}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int h = textureSize(uTex, 0).y;
  int half_ = int(uP0.y);
  vec4 acc = vec4(0.0);
  float sum = 0.0;
  for (int i = -half_; i <= half_; i++) {
    float k = exp(-float(i * i) / (2.0 * uP0.x * uP0.x));
    acc += texelFetch(uTex, ivec2(p.x, clamp(p.y + i, 0, h - 1)), 0) * k;
    sum += k;
  }
  float a = acc.a / sum;
  vec3 rgb = a > 0.0 ? (acc.rgb / sum) / a : vec3(0.0);
  outColor = vec4(clamp(rgb, 0.0, 1.0), clamp(a, 0.0, 1.0));
}`;

/** Unsharp mask: uTex original, uBlur blurred copy. uP0 = (amount, threshold). */
export const SHARPEN = `${HEADER}
uniform sampler2D uBlur;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(uTex, p, 0);
  vec3 b = texelFetch(uBlur, p, 0).rgb;
  vec3 d = s.rgb - b;
  float on = abs(luma(d)) >= uP0.y ? 1.0 : 0.0;
  outColor = vec4(clamp(s.rgb + d * uP0.x * on, 0.0, 1.0), s.a);
}`;

/** Bilinear resample of the source to the target size (no flip). */
export const RESAMPLE = `${HEADER}
uniform vec2 uSize;
void main() { outColor = texture(uTex, gl_FragCoord.xy / uSize); }`;

/** Final copy to the canvas, flipping rows so the image is upright. */
export const OUTPUT = `${HEADER}
void main() {
  ivec2 size = textureSize(uTex, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  outColor = texelFetch(uTex, ivec2(p.x, size.y - 1 - p.y), 0);
}`;

const OKLAB = `
vec3 oklab(vec3 c) {
  vec3 l = srgb2lin(c);
  vec3 lms = vec3(
    0.4122214708 * l.r + 0.5363325363 * l.g + 0.0514459929 * l.b,
    0.2119034982 * l.r + 0.6806995451 * l.g + 0.1073969566 * l.b,
    0.0883024619 * l.r + 0.2817188376 * l.g + 0.6299787005 * l.b);
  lms = pow(max(lms, vec3(0.0)), vec3(1.0 / 3.0));
  return vec3(
    0.2104542553 * lms.x + 0.793617785 * lms.y - 0.0040720468 * lms.z,
    1.9779984951 * lms.x - 2.428592205 * lms.y + 0.4505937099 * lms.z,
    0.0259040371 * lms.x + 0.7827717662 * lms.y - 0.808675766 * lms.z);
}
vec3 oklabToRgb(vec3 c) {
  float l = pow(c.x + 0.3963377774 * c.y + 0.2158037573 * c.z, 3.0);
  float m = pow(c.x - 0.1055613458 * c.y - 0.0638541728 * c.z, 3.0);
  float s = pow(c.x - 0.0894841775 * c.y - 1.291485548 * c.z, 3.0);
  vec3 lin = vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return lin2srgb(clamp(lin, 0.0, 1.0));
}
`;

/**
 * Color to transparent. uKeys[k] = (OKLab color, mode: 0 off, 1 global, 2 contiguous),
 * uKeyP[k] = (d0, d1), uMask bit k = inside key k's contiguous region, uP0.x = despill.
 */
export const KEY_OUT = `${HEADER}${OKLAB}
uniform highp usampler2D uMask;
uniform vec4 uKeys[4];
uniform vec4 uKeyP[4];
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 src = texelFetch(uTex, p, 0);
  vec3 lab = oklab(src.rgb);
  uint m = texelFetch(uMask, p, 0).r;
  float f = 1.0;
  for (int k = 0; k < 4; k++) {
    if (uKeys[k].w < 0.5) continue;
    if (uKeys[k].w > 1.5 && ((m >> uint(k)) & 1u) == 0u) continue;
    float d = distance(lab, uKeys[k].xyz);
    float d0 = uKeyP[k].x;
    float d1 = uKeyP[k].y;
    f = min(f, d1 > 0.0 ? smoothstep(d0, d0 + d1, d) : (d > d0 ? 1.0 : 0.0));
  }
  vec3 rgb = src.rgb;
  if (uP0.x > 0.0) {
    vec2 ab = lab.yz;
    bool changed = false;
    for (int k = 0; k < 4; k++) {
      if (uKeys[k].w < 0.5) continue;
      float len = length(uKeys[k].yz);
      if (len <= 0.02) continue;
      vec2 dir = uKeys[k].yz / len;
      float along = dot(ab, dir);
      if (along > 0.0) {
        ab -= dir * along * uP0.x;
        changed = true;
      }
    }
    if (changed) rgb = oklabToRgb(vec3(lab.x, ab));
  }
  outColor = vec4(clamp(rgb, 0.0, 1.0), src.a * f);
}`;

/** One direction of choke (min alpha) or expand (color of the most opaque neighbour). uP0 = (n, erode, dx, dy). */
export const MORPH = `${HEADER}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(uTex, 0);
  int n = int(uP0.x);
  ivec2 dir = ivec2(uP0.zw);
  vec4 own = texelFetch(uTex, p, 0);
  vec4 best = own;
  float a = own.a;
  for (int i = -n; i <= n; i++) {
    vec4 s = texelFetch(uTex, clamp(p + dir * i, ivec2(0), size - 1), 0);
    if (uP0.y > 0.5) a = min(a, s.a);
    else if (s.a > best.a) best = s;
  }
  outColor = uP0.y > 0.5 ? vec4(own.rgb, a) : best;
}`;

/**
 * Selective color (mirrors `selectiveColor` in @core/imaging/cpu).
 * uP0 = (target rgb, mode), uP1 = (amount, contrast, transparent, -),
 * uSelT = (hue, sat, light, -), uSelR = (hueRange, hueSoft, satTol, lightTol),
 * uSelF = (fill rgb, soft).
 */
export const SELECTIVE = `${HEADER}
uniform vec4 uSelT;
uniform vec4 uSelR;
uniform vec4 uSelF;
float band(float d, float tol, float soft) {
  return soft > 0.0 ? 1.0 - smoothstep(tol, tol + soft, d) : (d <= tol ? 1.0 : 0.0);
}
void main() {
  vec4 src = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  vec3 c = src.rgb;
  float a = src.a;
  vec3 hsv = rgb2hsv(c);
  float dh = abs(hsv.x - uSelT.x);
  dh = min(dh, 1.0 - dh);
  float light = (max(c.r, max(c.g, c.b)) + min(c.r, min(c.g, c.b))) * 0.5;
  float w = band(dh, uSelR.x, uSelR.y) * band(abs(hsv.y - uSelT.y), uSelR.z, uSelF.w) *
    band(abs(light - uSelT.z), uSelR.w, uSelF.w);
  float e = uP1.x * (1.0 - w);
  if (e > 0.0) {
    vec3 m;
    if (uP0.w < 0.5) {
      m = vec3(clamp((luma(c) - 0.5) * uP1.y + 0.5, 0.0, 1.0));
    } else if (uP0.w < 1.5) {
      float l = luma(c);
      m = l < 0.5 ? uP0.rgb * l * 2.0 : uP0.rgb + (1.0 - uP0.rgb) * (l - 0.5) * 2.0;
    } else {
      m = uSelF.rgb;
    }
    if (uP0.w > 1.5 && uP1.z > 0.5) a = a * (1.0 - e);
    else c = c + (m - c) * e;
  }
  outColor = vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 1.0));
}`;

/**
 * Halftone (mirrors `halftone` in @core/imaging/cpu).
 * uP0 = (cell size px, cos, sin, lines), uP1.x = color (one screen per channel).
 */
export const HALFTONE = `${HEADER}
const float PI = 3.14159265;
float edge(float r, float d, float aa) {
  float w = min(aa, r);
  return w > 0.0 ? smoothstep(r - w, r + w, d) : step(r, d);
}
float ink(float k, vec2 f, float aa) {
  if (k <= 0.0) return 0.0;
  if (k >= 1.0) return 1.0;
  if (uP0.w > 0.5) return 1.0 - edge(k * 0.5, abs(f.y), aa);
  if (k <= PI / 4.0) return 1.0 - edge(sqrt(k / PI), length(f), aa);
  return edge(sqrt((1.0 - k) / PI), length(0.5 - abs(f)), aa);
}
void main() {
  vec4 src = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0);
  vec2 p = gl_FragCoord.xy;
  vec2 cell = vec2(p.x * uP0.y + p.y * uP0.z, -p.x * uP0.z + p.y * uP0.y) / uP0.x;
  vec2 f = fract(cell) - 0.5;
  float aa = 0.75 / uP0.x;
  vec3 c;
  if (uP1.x > 0.5) {
    c = vec3(1.0 - ink(1.0 - src.r, f, aa), 1.0 - ink(1.0 - src.g, f, aa), 1.0 - ink(1.0 - src.b, f, aa));
  } else {
    c = vec3(1.0 - ink(1.0 - luma(src.rgb), f, aa));
  }
  outColor = vec4(c, src.a);
}`;

/** Uniforms for HALFTONE at a preview `scale`. */
export function halftoneUniforms(adj: Adjustment, scale: number): number[] {
  const a = (numParam(adj, 'angle') * Math.PI) / 180;
  return [
    Math.max(1, numParam(adj, 'size') * scale),
    Math.cos(a),
    Math.sin(a),
    strParam(adj, 'pattern') === 'lines' ? 1 : 0,
    strParam(adj, 'mode') === 'color' ? 1 : 0,
  ];
}
