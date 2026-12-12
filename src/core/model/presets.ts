import type { Padding, ProjectSettings } from './schema';
import { MM_PER_INCH, toMm, type Unit } from './units';

export interface PagePreset {
  id: string;
  name: string;
  description: string;
  /** Trim size in mm. */
  width: number;
  height: number;
  bleed: number;
  unit: Unit;
  dpi: number;
  readingDirection: 'ltr' | 'rtl';
}

const inch = (v: number) => v * MM_PER_INCH;

export const PAGE_PRESETS: readonly PagePreset[] = [
  {
    id: 'us-comic',
    name: 'US comic',
    description: '6.625 × 10.25 in trim, 0.125 in bleed',
    width: inch(6.625),
    height: inch(10.25),
    bleed: inch(0.125),
    unit: 'in',
    dpi: 300,
    readingDirection: 'ltr',
  },
  {
    id: 'us-comic-magazine',
    name: 'US magazine / graphic novel',
    description: '7 × 10.875 in trim',
    width: inch(7),
    height: inch(10.875),
    bleed: inch(0.125),
    unit: 'in',
    dpi: 300,
    readingDirection: 'ltr',
  },
  {
    id: 'euro-album',
    name: 'European album',
    description: '240 × 320 mm (Franco-Belgian)',
    width: 240,
    height: 320,
    bleed: 3,
    unit: 'mm',
    dpi: 300,
    readingDirection: 'ltr',
  },
  {
    id: 'manga-tankobon',
    name: 'Manga tankōbon (B6)',
    description: '128 × 182 mm, right-to-left',
    width: 128,
    height: 182,
    bleed: 3,
    unit: 'mm',
    dpi: 600,
    readingDirection: 'rtl',
  },
  {
    id: 'manga-b5',
    name: 'Manga magazine (B5)',
    description: '182 × 257 mm, right-to-left',
    width: 182,
    height: 257,
    bleed: 3,
    unit: 'mm',
    dpi: 600,
    readingDirection: 'rtl',
  },
  {
    id: 'a4',
    name: 'A4',
    description: '210 × 297 mm',
    width: 210,
    height: 297,
    bleed: 3,
    unit: 'mm',
    dpi: 300,
    readingDirection: 'ltr',
  },
  {
    id: 'a5',
    name: 'A5',
    description: '148 × 210 mm',
    width: 148,
    height: 210,
    bleed: 3,
    unit: 'mm',
    dpi: 300,
    readingDirection: 'ltr',
  },
  {
    id: 'letter',
    name: 'US Letter',
    description: '8.5 × 11 in',
    width: inch(8.5),
    height: inch(11),
    bleed: inch(0.125),
    unit: 'in',
    dpi: 300,
    readingDirection: 'ltr',
  },
  {
    id: 'webtoon',
    name: 'Webtoon strip',
    description: '800 × 1280 px episode segment',
    width: toMm(800, 'px', 72),
    height: toMm(1280, 'px', 72),
    bleed: 0,
    unit: 'px',
    dpi: 72,
    readingDirection: 'ltr',
  },
  {
    id: 'square',
    name: 'Square',
    description: '200 × 200 mm, good for social posts',
    width: 200,
    height: 200,
    bleed: 3,
    unit: 'mm',
    dpi: 300,
    readingDirection: 'ltr',
  },
];

export const DEFAULT_PRESET_ID = 'us-comic';

export function getPreset(id: string): PagePreset | undefined {
  return PAGE_PRESETS.find((p) => p.id === id);
}

/** Default padding: a little more at top and bottom, where the permanent padding matters most. */
export function defaultPadding(width: number, height: number): Padding {
  const base = Math.min(width, height);
  const side = round1(base * 0.07);
  const vertical = round1(height * 0.055);
  return { top: vertical, bottom: vertical, left: side, right: side };
}

export function settingsFromPreset(
  preset: PagePreset,
  overrides: Partial<ProjectSettings> = {},
): ProjectSettings {
  return {
    unit: preset.unit,
    dpi: preset.dpi,
    width: preset.width,
    height: preset.height,
    bleed: preset.bleed,
    padding: defaultPadding(preset.width, preset.height),
    defaultGutter: round1(Math.min(preset.width, preset.height) * 0.025),
    readingDirection: preset.readingDirection,
    firstPageAlone: true,
    presetId: preset.id,
    ...overrides,
  };
}

function round1(v: number) {
  return Math.round(v * 10) / 10;
}
