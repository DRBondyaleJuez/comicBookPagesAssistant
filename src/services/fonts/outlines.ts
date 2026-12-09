/**
 * Glyph outlines for SFX lettering, read from font files with opentype.js so
 * warps bend real vector outlines. Bundled fonts use their WOFF files; uploaded
 * fonts are read from the asset store. WOFF2 files cannot be read, so SFX in
 * those fonts are drawn letter by letter as text instead.
 */
import { parse, type Font, type Glyph } from 'opentype.js';
import type { Path } from '@core/balloons';
import type { SfxFont, SfxGlyphShape } from '@core/sfx';
import type { FontRef, Project } from '@core/model';
import { AssetService, getDatabase } from '../storage';
import comicNeue300 from '@fontsource/comic-neue/files/comic-neue-latin-300-normal.woff?url';
import comicNeue300i from '@fontsource/comic-neue/files/comic-neue-latin-300-italic.woff?url';
import comicNeue400 from '@fontsource/comic-neue/files/comic-neue-latin-400-normal.woff?url';
import comicNeue400i from '@fontsource/comic-neue/files/comic-neue-latin-400-italic.woff?url';
import comicNeue700 from '@fontsource/comic-neue/files/comic-neue-latin-700-normal.woff?url';
import comicNeue700i from '@fontsource/comic-neue/files/comic-neue-latin-700-italic.woff?url';
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff?url';
import patrickHand from '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff?url';
import luckiestGuy from '@fontsource/luckiest-guy/files/luckiest-guy-latin-400-normal.woff?url';
import creepster from '@fontsource/creepster/files/creepster-latin-400-normal.woff?url';
import nosifer from '@fontsource/nosifer/files/nosifer-latin-400-normal.woff?url';
import eater from '@fontsource/eater/files/eater-latin-400-normal.woff?url';
import butcherman from '@fontsource/butcherman/files/butcherman-latin-400-normal.woff?url';
import rubikGlitch from '@fontsource/rubik-glitch/files/rubik-glitch-latin-400-normal.woff?url';
import kalam300 from '@fontsource/kalam/files/kalam-latin-300-normal.woff?url';
import kalam400 from '@fontsource/kalam/files/kalam-latin-400-normal.woff?url';
import kalam700 from '@fontsource/kalam/files/kalam-latin-700-normal.woff?url';

export interface FontFaceSpec {
  family: string;
  weight: number;
  italic: boolean;
}

/** Bundled faces with readable (WOFF) files: family → weight → [normal, italic]. */
const BUNDLED: Record<string, Record<number, [string, string?]>> = {
  'Comic Neue': {
    300: [comicNeue300, comicNeue300i],
    400: [comicNeue400, comicNeue400i],
    700: [comicNeue700, comicNeue700i],
  },
  Bangers: { 400: [bangers] },
  'Patrick Hand': { 400: [patrickHand] },
  'Luckiest Guy': { 400: [luckiestGuy] },
  Creepster: { 400: [creepster] },
  Nosifer: { 400: [nosifer] },
  Eater: { 400: [eater] },
  Butcherman: { 400: [butcherman] },
  'Rubik Glitch': { 400: [rubikGlitch] },
  Kalam: { 300: [kalam300], 400: [kalam400], 700: [kalam700] },
};

function nearest<T>(options: Record<number, T>, weight: number): T | undefined {
  const keys = Object.keys(options).map(Number);
  if (!keys.length) return undefined;
  const best = keys.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  return options[best];
}

/** Adapts an opentype.js font to what SFX layout needs (em units, y down). */
export function sfxFontFrom(font: Font): SfxFont {
  const em = font.unitsPerEm || 1000;
  const glyphs = new Map<string, { glyph: Glyph; shape: SfxGlyphShape }>();
  const lookup = (char: string) => {
    let hit = glyphs.get(char);
    if (!hit) {
      const glyph = font.charToGlyph(char);
      // A missing letter (glyph 0) is drawn as text so the browser can fall back to another font.
      const path: Path | null =
        glyph.index === 0 && char.trim()
          ? null
          : glyph.getPath(0, 0, 1).commands.map((c) => {
              switch (c.type) {
                case 'M':
                case 'L':
                  return { op: c.type, x: c.x, y: c.y };
                case 'Q':
                  return { op: 'Q', cx: c.x1, cy: c.y1, x: c.x, y: c.y };
                case 'C':
                  return { op: 'C', c1x: c.x1, c1y: c.y1, c2x: c.x2, c2y: c.y2, x: c.x, y: c.y };
                default:
                  return { op: 'Z' };
              }
            });
      hit = { glyph, shape: { advance: (glyph.advanceWidth ?? em * 0.5) / em, path } };
      glyphs.set(char, hit);
    }
    return hit;
  };
  return {
    ascender: font.ascender / em,
    descender: font.descender / em,
    glyph: (char) => lookup(char).shape,
    kerning: (left, right) => font.getKerningValue(lookup(left).glyph, lookup(right).glyph) / em,
  };
}

const keyOf = (f: FontFaceSpec) => `${f.family}|${f.weight}|${f.italic ? 'i' : 'n'}`;

/** Loads and caches glyph outlines per font face. */
export class FontOutlines {
  private fonts = new Map<string, SfxFont | null>();
  private loading = new Map<string, Promise<void>>();
  private userFonts: FontRef[] = [];
  private listeners = new Set<() => void>();

  constructor(
    private readonly assets: AssetService = new AssetService(getDatabase()),
    private readonly fetchBytes: (url: string) => Promise<ArrayBuffer> = (url) =>
      fetch(url).then((r) => {
        if (!r.ok) throw new Error(`Could not load ${url}`);
        return r.arrayBuffer();
      }),
  ) {}

  /** Tells the loader which fonts the project has uploaded. */
  sync(project: Pick<Project, 'fonts'>) {
    const next = project.fonts.filter((f) => f.source === 'user' && f.hash);
    const before = new Set(this.userFonts.map((f) => f.hash));
    this.userFonts = next;
    // Forget faces that failed before an upload could provide them.
    if (next.some((f) => !before.has(f.hash))) {
      for (const [key, font] of this.fonts) if (!font) this.fonts.delete(key);
    }
  }

  /** The outlines of a face if loaded; null if loading, unavailable or failed. */
  get(face: FontFaceSpec): SfxFont | null {
    return this.fonts.get(keyOf(face)) ?? null;
  }

  /** Whether the face is loaded or known to be unreadable (nothing more will come). */
  settled(face: FontFaceSpec): boolean {
    return this.fonts.has(keyOf(face));
  }

  /** Called when a face finishes loading. */
  onLoad(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Starts loading a face's outlines; resolves when loaded or failed. */
  load(face: FontFaceSpec): Promise<void> {
    const key = keyOf(face);
    if (this.fonts.has(key)) return Promise.resolve();
    let p = this.loading.get(key);
    if (!p) {
      p = this.read(face)
        .then((bytes) => (bytes ? sfxFontFrom(parse(bytes)) : null))
        .catch(() => null)
        .then((font) => {
          this.fonts.set(key, font);
          this.loading.delete(key);
          if (font) for (const listener of this.listeners) listener();
        });
      this.loading.set(key, p);
    }
    return p;
  }

  private async read(face: FontFaceSpec): Promise<ArrayBuffer | null> {
    const user = this.userFonts.filter((f) => f.family === face.family);
    if (user.length) {
      const styled = user.filter((f) => !!f.italic === face.italic);
      const pool = styled.length ? styled : user;
      const best = pool.reduce((a, b) =>
        Math.abs((b.weight ?? 400) - face.weight) < Math.abs((a.weight ?? 400) - face.weight) ? b : a,
      );
      const blob = await this.assets.getBlob(best.hash!);
      return blob ? blob.arrayBuffer() : null;
    }
    const bundled = BUNDLED[face.family];
    const files = bundled && nearest(bundled, face.weight);
    const url = files && ((face.italic && files[1]) || files[0]);
    return url ? this.fetchBytes(url) : null;
  }
}

let shared: FontOutlines | null = null;

export function getFontOutlines(): FontOutlines {
  shared ??= new FontOutlines();
  return shared;
}
