import { describe, expect, it } from 'vitest';
import { imageInfo, loadImage } from '../../../tools/shared/images';

const bytes = (base64: string) => Buffer.from(base64, 'base64');
// 6 × 4 px images drawn by a browser.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAYAAAAECAYAAACtBE5DAAAAIklEQVR4AZTJMQ0AAAwCwQYl+FdSV2AABj756fCk0rjSDgYAAP//buYX3QAAAAZJREFUAwApAAwzeD2lwAAAAABJRU5ErkJggg==';
const VP8 = bytes('VlA4ICYAAABwAQCdASoGAAQAB0CWJaACdAFAAAD+4uCjCaSdH8zfPX7YwYAA');
const VP8L = bytes('VlA4TBEAAAAvBcAAEAdQkCIXpGaBiOh/AAA=');

const chunk = (type: string, data: Buffer) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([size, Buffer.from(type), data, Buffer.alloc(4)]);
};
const riff = (...chunks: Buffer[]) => {
  const body = Buffer.concat([Buffer.from('WEBP'), ...chunks, Buffer.alloc(8)]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from('RIFF'), size, body]);
};
/** A JPEG with just enough in it: an optional EXIF orientation and the size. */
const jpeg = (orientation?: number) => {
  const exif = Buffer.alloc(34);
  exif.writeUInt16BE(0xffe1, 0);
  exif.writeUInt16BE(32, 2);
  exif.write('Exif\0\0II*\0', 4, 'latin1');
  exif.writeUInt32LE(8, 14);
  exif.writeUInt16LE(1, 18);
  exif.writeUInt16LE(0x0112, 20);
  exif.writeUInt16LE(3, 22);
  exif.writeUInt32LE(1, 24);
  exif.writeUInt16LE(orientation ?? 1, 28);
  const frame = Buffer.from('ffc0001108000400060301220002110103110100', 'hex');
  return Buffer.concat([Buffer.from('ffd8', 'hex'), ...(orientation ? [exif] : []), frame]);
};

describe('image headers', () => {
  it('reads PNG, with transparency from its color type or a tRNS chunk', () => {
    expect(imageInfo(bytes(PNG))).toEqual({ mime: 'image/png', width: 6, height: 4, hasAlpha: true });
    const header = (type: number) => {
      const h = Buffer.alloc(13);
      h.writeUInt32BE(6, 0);
      h.writeUInt32BE(4, 4);
      h[8] = 8;
      h[9] = type;
      return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', h)]);
    };
    const pixels = chunk('IDAT', Buffer.alloc(3));
    expect(imageInfo(Buffer.concat([header(2), pixels])).hasAlpha).toBe(false);
    const palette = Buffer.concat([
      header(3),
      chunk('PLTE', Buffer.alloc(3)),
      chunk('tRNS', Buffer.alloc(1)),
      pixels,
    ]);
    expect(imageInfo(palette).hasAlpha).toBe(true);
  });

  it('reads JPEG the way browsers show it', () => {
    expect(imageInfo(jpeg())).toEqual({ mime: 'image/jpeg', width: 6, height: 4, hasAlpha: false });
    expect(imageInfo(jpeg(3))).toMatchObject({ width: 6, height: 4 });
    expect(imageInfo(jpeg(6))).toMatchObject({ width: 4, height: 6 });
  });

  it('reads GIF', () => {
    expect(imageInfo(bytes('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'))).toEqual({
      mime: 'image/gif',
      width: 1,
      height: 1,
      hasAlpha: true,
    });
  });

  it('reads the three kinds of WebP', () => {
    expect(imageInfo(riff(VP8))).toMatchObject({ mime: 'image/webp', width: 6, height: 4, hasAlpha: false });
    expect(imageInfo(riff(VP8L))).toMatchObject({ width: 6, height: 4, hasAlpha: true });
    const extended = Buffer.from('565038580a00000010000000050000030000', 'hex');
    expect(imageInfo(riff(extended, VP8))).toMatchObject({ width: 6, height: 4, hasAlpha: true });
  });

  it('refuses what it cannot read', async () => {
    expect(() => imageInfo(Buffer.from('<?xml version="1.0"?><svg xmlns="…">'.padEnd(60)))).toThrow(/SVG/);
    expect(() => imageInfo(Buffer.from('hello there, this is not an image'))).toThrow(/not a PNG/);
    await expect(loadImage('nothing-here.png')).rejects.toThrow(/no file at/);
    expect(await loadImage(`data:image/png;base64,${PNG}`)).toMatchObject({ name: 'image', width: 6 });
  });
});
