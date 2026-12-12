import type { Fill, Gradient, SfxFill } from '../model';
import { colorAlpha, createGradient, gradientCss, sampleGradient } from './gradient';

export interface GradientPreset {
  id: string;
  name: string;
  gradient: Gradient;
}

const preset = (
  id: string,
  name: string,
  colors: (string | [offset: number, color: string])[],
  overrides: Partial<Gradient> = {},
): GradientPreset => ({
  id,
  name,
  gradient: {
    ...createGradient('#000000', '#ffffff', overrides),
    stops: colors.map((c, i) =>
      typeof c === 'string'
        ? { offset: Math.round((i / (colors.length - 1)) * 1000) / 1000, color: c }
        : { offset: c[0], color: c[1] },
    ),
  },
});

/** Ready-made gradients for comic skies, light, metal and fades. */
export const GRADIENT_PRESETS: GradientPreset[] = [
  preset('day', 'Day sky', ['#2f7fd1', '#a9dcf5', '#f4fbff']),
  preset('sunset', 'Sunset', ['#3a2a6b', '#d6456b', '#ff9a3d', '#ffe08a']),
  preset('night', 'Night sky', ['#05060f', '#16204d', '#3d4f94']),
  preset('storm', 'Storm', ['#23272f', '#5c6773', '#aab4bb']),
  preset('fire', 'Fire', ['#ffe14a', '#ff7a1a', '#b3121f']),
  preset('toxic', 'Toxic', ['#eaff6b', '#5ec22e', '#0c4a2a']),
  preset('steel', 'Steel', [
    [0, '#f2f4f7'],
    [0.45, '#9aa4b1'],
    [0.5, '#5d6775'],
    [1, '#d5dae1'],
  ]),
  preset('gold', 'Gold', [
    [0, '#fff3b0'],
    [0.5, '#e0a526'],
    [0.55, '#a86a10'],
    [1, '#ffe08a'],
  ]),
  preset('glow', 'Glow', ['#ffffff', '#ffe98a', '#ff8a1a'], { kind: 'radial' }),
  preset('spotlight', 'Spotlight', ['#ffffff00', '#17161ccc'], { kind: 'radial' }),
  preset('fade-down', 'Fade down', ['#17161c', '#17161c00']),
  preset('fade-up', 'Fade up', ['#17161c00', '#17161c']),
];

/** One color standing for a fill where a gradient or image cannot show (layer swatches, knockouts). */
export function fillSampleColor(fill: Fill | SfxFill): string | null {
  switch (fill.type) {
    case 'color':
      return fill.color;
    case 'gradient':
      return sampleGradient(fill.stops, 0.5);
    case 'tone':
      return fill.tone.color;
    default:
      return null;
  }
}

/** A CSS background standing for a fill, for swatches; undefined for none and images. */
export function fillCss(fill: Fill | SfxFill): string | undefined {
  return fill.type === 'gradient' ? gradientCss(fill) : (fillSampleColor(fill) ?? undefined);
}

/** Whether what lies behind a fill can show through it (transparent pixels of an image itself don't count). */
export function fillIsTranslucent(fill: Fill): boolean {
  if (fill.type === 'color') return colorAlpha(fill.color) < 1;
  if (fill.type === 'image') return fill.image.opacity < 1 || !!fill.image.fade;
  if (fill.type === 'gradient') return fill.stops.some((s) => colorAlpha(s.color) < 1);
  return false;
}
