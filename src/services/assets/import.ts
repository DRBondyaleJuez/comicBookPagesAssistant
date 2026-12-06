import type { AnalyzedImage } from './processing';
import type { ImageProcessor } from './processor';

/** Image types the library accepts, and the extensions they come with. */
export const IMPORT_TYPES: Record<string, string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
  'image/svg+xml': ['svg'],
};

export const IMPORT_ACCEPT = Object.entries(IMPORT_TYPES)
  .flatMap(([type, exts]) => [type, ...exts.map((e) => `.${e}`)])
  .join(',');

/** The image type of a file, from its MIME type or else its extension; null if it is not one we import. */
export function importType(file: { name: string; type: string }): string | null {
  if (IMPORT_TYPES[file.type]) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return Object.entries(IMPORT_TYPES).find(([, exts]) => exts.includes(ext))?.[0] ?? null;
}

/** A display name: the file name without its extension. */
export function assetName(fileName: string): string {
  const base = fileName.replace(/\.[^./\\]+$/, '').trim();
  return base || 'Pasted image';
}

/** Draws an SVG to a PNG so it prints like any other image. Needs the DOM (main thread). */
export async function rasterizeSvg(file: Blob, longSide: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([await file.text()], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let width = img.naturalWidth || 1000;
    let height = img.naturalHeight || 1000;
    // Vector art scales freely: render it large enough to print the full page.
    const scale = Math.max(1, Math.min(8000, longSide) / Math.max(width, height));
    width = Math.round(width * scale);
    height = Math.round(height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not rasterize the SVG'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface PreparedImage extends AnalyzedImage {
  name: string;
}

/**
 * Turns a dropped, pasted or picked file into storable image data: SVGs are
 * rasterized (at `svgLongSide` px), GIFs keep their first frame, and every
 * image gets its size, transparency flag and a thumbnail.
 */
export async function prepareImage(
  file: File,
  processor: ImageProcessor,
  svgLongSide: number,
): Promise<PreparedImage> {
  const type = importType(file);
  if (!type) throw new Error('Not a supported image type');
  let blob: Blob = file.type === type ? file : new Blob([file], { type });
  if (type === 'image/svg+xml') blob = await rasterizeSvg(blob, svgLongSide);
  const analyzed = await processor.analyze(blob);
  return { ...analyzed, name: assetName(file.name) };
}
