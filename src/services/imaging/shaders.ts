import type { Adjustment, AdjustmentType } from '@core/model';
import { hsl2rgb, luma, numParam } from '@core/imaging';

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
