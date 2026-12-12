import type { FontRef, Project } from '../model';

export interface FontFamilyInfo {
  family: string;
  /** Label in menus. */
  label: string;
  source: 'bundled' | 'user';
  /** Weights available (100–900). */
  weights: number[];
  italic: boolean;
  /** What the font suits, for the picker. */
  note?: string;
}

/** Fonts that ship with the app (loaded from @fontsource packages). */
export const BUNDLED_FONTS: readonly FontFamilyInfo[] = [
  {
    family: 'Comic Neue',
    label: 'Comic Neue',
    source: 'bundled',
    weights: [300, 400, 700],
    italic: true,
    note: 'Dialogue',
  },
  {
    family: 'Bangers',
    label: 'Bangers',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'SFX, titles',
  },
  {
    family: 'Patrick Hand',
    label: 'Patrick Hand',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'Hand lettering',
  },
  {
    family: 'Luckiest Guy',
    label: 'Luckiest Guy',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'SFX, logos',
  },
  {
    family: 'Creepster',
    label: 'Creepster',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'SFX, horror',
  },
  {
    family: 'Nosifer',
    label: 'Nosifer',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'SFX, blood',
  },
  {
    family: 'Eater',
    label: 'Eater',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'SFX, distorted',
  },
  {
    family: 'Butcherman',
    label: 'Butcherman',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'SFX, dripping',
  },
  {
    family: 'Rubik Glitch',
    label: 'Rubik Glitch',
    source: 'bundled',
    weights: [400],
    italic: false,
    note: 'SFX, glitch',
  },
  {
    family: 'Kalam',
    label: 'Kalam',
    source: 'bundled',
    weights: [300, 400, 700],
    italic: false,
    note: 'Notes',
  },
  {
    family: 'Inter Variable',
    label: 'Inter',
    source: 'bundled',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
    italic: false,
    note: 'Clean sans',
  },
];

/** Every family a project can use: bundled ones, then the project's uploaded fonts. */
export function projectFontFamilies(project: Pick<Project, 'fonts'>): FontFamilyInfo[] {
  const user = new Map<string, FontFamilyInfo>();
  for (const f of project.fonts) {
    if (f.source !== 'user') continue;
    const info = user.get(f.family) ?? {
      family: f.family,
      label: f.family,
      source: 'user' as const,
      weights: [],
      italic: false,
    };
    const w = f.weight ?? 400;
    if (!info.weights.includes(w)) info.weights.push(w);
    if (f.italic) info.italic = true;
    user.set(f.family, info);
  }
  const bundled = new Set(BUNDLED_FONTS.map((f) => f.family));
  return [
    ...BUNDLED_FONTS,
    ...[...user.values()]
      .filter((f) => !bundled.has(f.family))
      .map((f) => ({ ...f, weights: f.weights.sort((a, b) => a - b) })),
  ];
}

/** The available weight closest to the wanted one. */
export function nearestWeight(weights: readonly number[], wanted: number): number {
  if (!weights.length) return wanted;
  return weights.reduce((best, w) => (Math.abs(w - wanted) < Math.abs(best - wanted) ? w : best));
}

const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin',
  200: 'Extra light',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'Semibold',
  700: 'Bold',
  800: 'Extra bold',
  900: 'Black',
};

export function weightName(weight: number): string {
  return WEIGHT_NAMES[weight] ?? String(weight);
}

/**
 * Guesses family, weight and style from a font file name such as
 * "MyFont-BoldItalic.otf". The user can correct them before adding.
 */
export function guessFontFace(fileName: string): Pick<FontRef, 'family' | 'weight' | 'italic'> {
  const base = fileName.replace(/\.[^.]+$/, '');
  const [familyPart, stylePart = ''] = base.split(/[-_](?=[^-_]*$)/);
  const style = stylePart.toLowerCase();
  const weights: [RegExp, number][] = [
    [/thin|hairline/, 100],
    [/extra ?light|ultra ?light/, 200],
    [/light/, 300],
    [/medium/, 500],
    [/semi ?bold|demi ?bold/, 600],
    [/extra ?bold|ultra ?bold/, 800],
    [/black|heavy/, 900],
    [/bold/, 700],
  ];
  const weight = weights.find(([re]) => re.test(style))?.[1] ?? 400;
  const known = style && (weights.some(([re]) => re.test(style)) || /italic|oblique|regular/.test(style));
  const family = (known ? familyPart! : base)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  return { family: family || 'Custom font', weight, italic: /italic|oblique/.test(style) };
}

const FONT_TYPES: Record<string, string> = {
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

/** The MIME type of an accepted font file, or null if it is not one. */
export function fontMime(fileName: string): string | null {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return FONT_TYPES[ext] ?? null;
}
