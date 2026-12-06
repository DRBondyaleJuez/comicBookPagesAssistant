/**
 * Image decoding, analysis and resampling. Runs inside the image Worker, or
 * on the main thread when Workers are not available, so it uses only APIs
 * both have: createImageBitmap and OffscreenCanvas (with a DOM canvas fallback).
 */

/** Long side of stored thumbnails, in pixels. */
export const THUMBNAIL_SIZE = 320;
/** Long side of the sample scanned for transparency. */
const ALPHA_SAMPLE = 512;

export interface AnalyzedImage {
  /** The bytes to store: the original, or a PNG of the first frame for formats we flatten (GIF). */
  blob: Blob;
  width: number;
  height: number;
  hasAlpha: boolean;
  thumbnail: Blob;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(canvas: AnyCanvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error('Canvas 2D is not available');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

async function encode(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image'))), type, quality),
  );
}

/** Size that fits `max` on the long side, never enlarging. */
export function fitWithin(width: number, height: number, max: number) {
  const s = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/** Draws a bitmap at a size, letting the browser resample with its best filter. */
async function drawResized(source: Blob | ImageBitmap, width: number, height: number): Promise<AnyCanvas> {
  const bitmap = await createImageBitmap(source, {
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: 'high',
  });
  try {
    const canvas = makeCanvas(width, height);
    context2d(canvas).drawImage(bitmap, 0, 0, width, height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

/** Whether any sampled pixel is not fully opaque. */
function hasTransparency(canvas: AnyCanvas): boolean {
  const data = context2d(canvas).getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
  return false;
}

const OPAQUE_TYPES = new Set(['image/jpeg']);
/** Formats stored as a PNG of their first frame. */
const FLATTEN_TYPES = new Set(['image/gif']);

export async function analyzeImage(blob: Blob): Promise<AnalyzedImage> {
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  try {
    let stored = blob;
    if (FLATTEN_TYPES.has(blob.type)) {
      const canvas = makeCanvas(width, height);
      context2d(canvas).drawImage(bitmap, 0, 0);
      stored = await encode(canvas, 'image/png');
    }
    let hasAlpha = false;
    if (!OPAQUE_TYPES.has(blob.type)) {
      const sample = fitWithin(width, height, ALPHA_SAMPLE);
      hasAlpha = hasTransparency(await drawResized(bitmap, sample.width, sample.height));
    }
    const t = fitWithin(width, height, THUMBNAIL_SIZE);
    const thumbnail = await encode(await drawResized(bitmap, t.width, t.height), 'image/webp', 0.85);
    return { blob: stored, width, height, hasAlpha, thumbnail };
  } finally {
    bitmap.close();
  }
}

/** Resamples an image to an exact size, keeping its format (GIFs and SVGs become PNGs). */
export async function resizeImage(blob: Blob, width: number, height: number): Promise<Blob> {
  const canvas = await drawResized(blob, width, height);
  const type = blob.type === 'image/jpeg' || blob.type === 'image/webp' ? blob.type : 'image/png';
  return encode(canvas, type, type === 'image/png' ? undefined : 0.92);
}

export type ImageTask =
  { kind: 'analyze'; blob: Blob } | { kind: 'resize'; blob: Blob; width: number; height: number };

export type ImageTaskResult<T extends ImageTask> = T extends { kind: 'analyze' } ? AnalyzedImage : Blob;

export function runImageTask(task: ImageTask): Promise<AnalyzedImage | Blob> {
  return task.kind === 'analyze' ? analyzeImage(task.blob) : resizeImage(task.blob, task.width, task.height);
}
