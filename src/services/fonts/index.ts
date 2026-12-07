import { fontMime, guessFontFace } from '@core/text';
import { newId, type FontRef, type Project } from '@core/model';
import { AssetService, getDatabase } from '../storage';

/** Largest font file accepted (bytes). */
export const MAX_FONT_BYTES = 15 * 1024 * 1024;

export class FontImportError extends Error {}

/**
 * Keeps a project's uploaded fonts registered with the browser (FontFace API)
 * so the canvas, thumbnails and exports can draw with them.
 */
export class FontRegistry {
  private faces = new Map<string, FontFace>();

  constructor(private readonly assets: AssetService = new AssetService(getDatabase())) {}

  /** Registers every uploaded font of the project that is not registered yet; returns when they are loaded. */
  async sync(project: Pick<Project, 'fonts'>): Promise<void> {
    const wanted = project.fonts.filter((f) => f.source === 'user' && f.hash);
    const keys = new Set(wanted.map(faceKey));
    for (const [key, face] of this.faces) {
      if (!keys.has(key)) {
        document.fonts.delete(face);
        this.faces.delete(key);
      }
    }
    await Promise.all(
      wanted.map(async (font) => {
        const key = faceKey(font);
        if (this.faces.has(key)) return;
        const blob = await this.assets.getBlob(font.hash!);
        if (!blob) return;
        const face = new FontFace(font.family, await blob.arrayBuffer(), descriptors(font));
        this.faces.set(key, face);
        try {
          await face.load();
          document.fonts.add(face);
        } catch {
          this.faces.delete(key);
        }
      }),
    );
  }

  /**
   * Checks and stores a font file. Returns a FontRef to add with `font.add`
   * (family, weight and style guessed from the file name, editable before adding).
   */
  async import(file: File): Promise<FontRef> {
    const mime = fontMime(file.name);
    if (!mime) throw new FontImportError(`${file.name} is not a TTF, OTF, WOFF or WOFF2 font`);
    if (file.size > MAX_FONT_BYTES) throw new FontImportError(`${file.name} is larger than 15 MB`);
    const data = await file.arrayBuffer();
    try {
      // Refuse files the browser cannot use before storing them.
      await new FontFace('cbpm-font-check', data).load();
    } catch {
      throw new FontImportError(`${file.name} could not be read as a font`);
    }
    const info = await this.assets.put(new Blob([data], { type: mime }), { width: 1, height: 1 });
    const face = guessFontFace(file.name);
    return {
      id: newId('font'),
      source: 'user',
      family: face.family,
      weight: face.weight,
      italic: face.italic,
      hash: info.hash,
      fileName: file.name,
      mime,
      bytes: info.bytes,
    };
  }
}

function faceKey(font: FontRef) {
  return `${font.family}|${font.weight ?? 400}|${font.italic ? 'i' : 'n'}|${font.hash}`;
}

function descriptors(font: FontRef): FontFaceDescriptors {
  return { weight: String(font.weight ?? 400), style: font.italic ? 'italic' : 'normal' };
}

let shared: FontRegistry | null = null;

export function getFontRegistry(): FontRegistry {
  shared ??= new FontRegistry();
  return shared;
}
export * from './outlines';
