/** Perceptual fingerprints (difference hash) for spotting images that look alike. */

/**
 * A 64-bit difference hash as 16 hex digits: the picture shrunk to 9×8 gray
 * pixels, one bit per pair of neighbours (is the left one brighter?).
 */
export async function imageFingerprint(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob, { resizeWidth: 9, resizeHeight: 8, resizeQuality: 'medium' });
  const canvas = new OffscreenCanvas(9, 8);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 9, 8);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = ctx.getImageData(0, 0, 9, 8).data;
  const gray = (x: number, y: number) => {
    const i = (y * 9 + x) * 4;
    return 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
  };
  let hex = '';
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (gray(x, y) > gray(x + 1, y) ? 1 : 0);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** Fingerprints by file hash, computed once per hash. */
export class FingerprintCache {
  private readonly known = new Map<string, Promise<string | null>>();

  constructor(private readonly getBlob: (hash: string) => Promise<Blob | undefined>) {}

  get(hash: string): Promise<string | null> {
    let p = this.known.get(hash);
    if (!p) {
      p = this.getBlob(hash).then(
        (blob) => (blob ? imageFingerprint(blob).catch(() => null) : null),
        () => null,
      );
      this.known.set(hash, p);
    }
    return p;
  }

  async all(hashes: Iterable<string>): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    await Promise.all(
      [...new Set(hashes)].map(async (h) => {
        const f = await this.get(h);
        if (f) out.set(h, f);
      }),
    );
    return out;
  }
}
