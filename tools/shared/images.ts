/** Reading images in Node: where they come from, and their size and transparency from the file's header. */
import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ImageInfo {
  mime: string;
  width: number;
  height: number;
  /** Whether the format says it has transparency; the pixels are not checked. */
  hasAlpha: boolean;
}

const ascii = (b: Buffer, at: number, length: number) => b.toString('latin1', at, at + length);

const isSvg = (b: Buffer) =>
  /^\s*(?:\ufeff|\u00ef\u00bb\u00bf)?\s*</.test(ascii(b, 0, 100)) && /<svg[\s>]/i.test(ascii(b, 0, 2000));

function png(b: Buffer): ImageInfo {
  const colorType = b[25]!;
  let hasAlpha = colorType === 4 || colorType === 6;
  // A tRNS chunk before the pixels makes a palette or plain image transparent.
  for (let at = 8; !hasAlpha && at + 8 <= b.length; at += 12 + b.readUInt32BE(at)) {
    const type = ascii(b, at + 4, 4);
    if (type === 'tRNS') hasAlpha = true;
    if (type === 'IDAT') break;
  }
  return { mime: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20), hasAlpha };
}

/** The EXIF orientation (1–8) in an APP1 segment, or 1. */
function exifOrientation(segment: Buffer): number {
  if (ascii(segment, 0, 4) !== 'Exif') return 1;
  const tiff = segment.subarray(6);
  const little = ascii(tiff, 0, 2) === 'II';
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  const ifd = u32(4);
  for (let i = 0; i < u16(ifd); i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return 1;
}

function jpeg(b: Buffer): ImageInfo {
  let orientation = 1;
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 0xff) break;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = b.readUInt16BE(at + 2);
    if (marker === 0xe1) {
      try {
        orientation = exifOrientation(b.subarray(at + 4, at + 2 + length));
      } catch {
        // Unreadable EXIF: browsers ignore it too.
      }
    }
    // Start-of-frame markers hold the size; C4, C8 and CC mean something else.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = b.readUInt16BE(at + 5);
      const width = b.readUInt16BE(at + 7);
      // Orientations 5–8 turn the picture on its side, as browsers show it.
      const turned = orientation >= 5 && orientation <= 8;
      return {
        mime: 'image/jpeg',
        width: turned ? height : width,
        height: turned ? width : height,
        hasAlpha: false,
      };
    }
    at += 2 + length;
  }
  throw new Error('the JPEG has no size');
}

function gif(b: Buffer): ImageInfo {
  // A graphic control extension with the transparency bit set.
  const at = b.indexOf(Buffer.from([0x21, 0xf9, 0x04]));
  const hasAlpha = at >= 0 && (b[at + 3]! & 1) === 1;
  return { mime: 'image/gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8), hasAlpha };
}

function webp(b: Buffer): ImageInfo {
  const mime = 'image/webp';
  const kind = ascii(b, 12, 4);
  if (kind === 'VP8X') {
    const size = (at: number) => b.readUIntLE(at, 3) + 1;
    return { mime, width: size(24), height: size(27), hasAlpha: (b[20]! & 0x10) !== 0 };
  }
  if (kind === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return {
      mime,
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
      hasAlpha: ((bits >> 28) & 1) === 1,
    };
  }
  return { mime, width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff, hasAlpha: false };
}

/** Reads an image's type and size from its first bytes. Throws when it is not one the app can use. */
export function imageInfo(data: Uint8Array): ImageInfo {
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let info: ImageInfo | null = null;
  if (b.length > 25 && b.readUInt32BE(0) === 0x89504e47) info = png(b);
  else if (b.length > 10 && b.readUInt16BE(0) === 0xffd8) info = jpeg(b);
  else if (b.length > 10 && /^GIF8[79]a$/.test(ascii(b, 0, 6))) info = gif(b);
  else if (b.length > 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') info = webp(b);
  else if (isSvg(b)) {
    throw new Error('SVG files need the app to turn them into pixels; save it as PNG first');
  }
  if (!info?.width || !info.height) throw new Error('it is not a PNG, JPG, WebP or GIF image');
  return info;
}

/** A source's bytes and its file name. */
async function readSource(
  source: string,
  folder: string,
): Promise<{ data: Uint8Array<ArrayBuffer>; name: string }> {
  let data: Uint8Array<ArrayBuffer>;
  let fileName = 'image';
  if (/^(data:|https?:)/i.test(source)) {
    const res = await fetch(source);
    if (!res.ok) throw new Error(`the address answered ${res.status}`);
    data = new Uint8Array(await res.arrayBuffer());
    if (!source.startsWith('data:')) {
      fileName = decodeURIComponent(new URL(source).pathname.split('/').pop() || fileName);
    }
  } else {
    const path = source.startsWith('file:') ? fileURLToPath(source) : resolve(folder, source);
    try {
      data = new Uint8Array(await readFile(path));
    } catch (err) {
      const { code } = err as NodeJS.ErrnoException;
      throw new Error(code === 'ENOENT' ? `there is no file at ${path}` : `${path} cannot be read`, {
        cause: err,
      });
    }
    fileName = basename(path);
  }
  return { data, name: basename(fileName, extname(fileName)) || 'image' };
}

export interface LoadedImage extends ImageInfo {
  data: Uint8Array<ArrayBuffer>;
  /** The file's name without its extension. */
  name: string;
}

/** Loads an image from a file path (relative to `folder`), a file: or web address, or a data: URL. */
export async function loadImage(source: string, folder = process.cwd()): Promise<LoadedImage> {
  const { data, name } = await readSource(source, folder);
  return { ...imageInfo(data), data, name };
}

/** An image as a data: URL for the app, which can also use SVG. Anything else is refused. */
export async function imageDataUrl(
  source: string,
  folder = process.cwd(),
): Promise<{ dataUrl: string; name: string }> {
  const { data, name } = await readSource(source, folder);
  const bytes = Buffer.from(data.buffer);
  const mime = isSvg(bytes) ? 'image/svg+xml' : imageInfo(data).mime;
  return { dataUrl: `data:${mime};base64,${bytes.toString('base64')}`, name };
}
