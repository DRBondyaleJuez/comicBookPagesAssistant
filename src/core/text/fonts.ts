import type { FontRef, Project } from '../model';

/** What a bundled font suits; the font lists are arranged by it. */
export type FontGroup = 'speech' | 'action' | 'horror' | 'era';

export const FONT_GROUPS: readonly { id: FontGroup; label: string }[] = [
  { id: 'speech', label: 'Dialogue and handwriting' },
  { id: 'action', label: 'Action and titles' },
  { id: 'horror', label: 'Horror' },
  { id: 'era', label: 'Eras and machines' },
];

export interface FontFamilyInfo {
  family: string;
  /** Label in menus. */
  label: string;
  source: 'bundled' | 'user';
  /** Weights available (100–900). */
  weights: number[];
  italic: boolean;
  /** Bundled fonts only: where it is listed and what it suits. */
  group?: FontGroup;
  hint?: string;
}

const bundled = (
  group: FontGroup,
  family: string,
  hint: string,
  more: Partial<FontFamilyInfo> = {},
): FontFamilyInfo => ({
  family,
  label: family,
  source: 'bundled',
  weights: [400],
  italic: false,
  group,
  hint,
  ...more,
});

/**
 * Fonts that ship with the app (loaded from @fontsource packages), in the order
 * of FONT_GROUPS. A new one also needs its styles in src/ui/theme/base.css and
 * its outlines in src/services/fonts/outlines.ts.
 */
export const BUNDLED_FONTS: readonly FontFamilyInfo[] = [
  bundled('speech', 'Comic Neue', 'Dialogue', { weights: [300, 400, 700], italic: true }),
  bundled('speech', 'Patrick Hand', 'Hand lettering'),
  bundled('speech', 'Kalam', 'Notes', { weights: [300, 400, 700] }),
  bundled('speech', 'Inter Variable', 'Clean sans', {
    label: 'Inter',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  }),
  bundled('speech', 'Gloria Hallelujah', 'Schoolbook hand'),
  bundled('speech', 'Shadows Into Light', 'Thin handwriting'),
  bundled('action', 'Bangers', 'SFX, titles'),
  bundled('action', 'Luckiest Guy', 'SFX, logos'),
  bundled('action', 'Permanent Marker', 'Marker'),
  bundled('action', 'Carter One', 'Titles'),
  bundled('action', 'Boogaloo', 'Cartoon'),
  bundled('action', 'Anton', 'Headlines, shouting'),
  bundled('action', 'Bungee', 'Signs, impacts'),
  bundled('action', 'Black Ops One', 'Military'),
  bundled('action', 'Faster One', 'Speed'),
  bundled('horror', 'Creepster', 'Classic horror'),
  bundled('horror', 'Nosifer', 'Blood'),
  bundled('horror', 'Eater', 'Infected'),
  bundled('horror', 'Butcherman', 'Hacked, dripping'),
  bundled('horror', 'Rubik Glitch', 'Glitch'),
  bundled('horror', 'Lacquer', 'Dripping brush'),
  bundled('horror', 'Rubik Wet Paint', 'Wet paint, blood'),
  bundled('horror', 'Rubik Beastly', 'Fur, beasts'),
  bundled('horror', 'Rubik Burned', 'Burnt'),
  bundled('horror', 'Rubik Distressed', 'Worn, decayed'),
  bundled('horror', 'Metal Mania', 'Heavy metal'),
  bundled('horror', 'New Rocker', 'Gothic, sharp'),
  bundled('horror', 'Jolly Lodger', 'Haunted house'),
  bundled('horror', 'Griffy', 'Witches'),
  bundled('horror', 'Mystery Quest', 'Curses, spells'),
  bundled('horror', 'Frijole', 'Cracked'),
  bundled('horror', 'Piedra', 'Carved stone'),
  bundled('horror', 'Trade Winds', 'Pirates, ghosts'),
  bundled('horror', 'Pirata One', 'Blackletter'),
  bundled('horror', 'UnifrakturMaguntia', 'Old grimoire'),
  bundled('horror', 'Caesar Dressing', 'Ancient ruins'),
  bundled('horror', 'Rock Salt', 'Frantic scrawl'),
  bundled('horror', 'Reenie Beanie', 'Diary of a victim'),
  bundled('horror', 'Special Elite', 'Old typewriter'),
  bundled('era', 'Press Start 2P', 'Video games'),
  bundled('era', 'VT323', 'Computer terminal'),
  bundled('era', 'Orbitron', 'Robots, science fiction'),
  bundled('era', 'Rye', 'Western'),
  bundled('era', 'MedievalSharp', 'Medieval'),
];

/** Whether a font answers a search for its name, its group ("horror") or its use ("blood"). */
export function matchesFont(
  font: FontFamilyInfo,
  query: string,
  translate: (text: string) => string = (t) => t,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const group = FONT_GROUPS.find((g) => g.id === font.group)?.label;
  return [font.label, group, font.hint].some(
    (t) => t && (t.toLowerCase().includes(q) || translate(t).toLowerCase().includes(q)),
  );
}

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
  const shipped = new Set(BUNDLED_FONTS.map((f) => f.family));
  return [
    ...BUNDLED_FONTS,
    ...[...user.values()]
      .filter((f) => !shipped.has(f.family))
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
