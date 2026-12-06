import type { AssetRecord, CbpmDatabase } from './db';

/** What is already known about an image when it is stored. */
export interface ImageMeta {
  width: number;
  height: number;
  hasAlpha?: boolean;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

export type DimensionReader = (blob: Blob) => Promise<ImageDimensions>;

/** Reads pixel dimensions with the browser's image decoder. */
export const browserDimensionReader: DimensionReader = async (blob) => {
  const bitmap = await createImageBitmap(blob);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
};

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export type AssetInfo = Omit<AssetRecord, 'data'>;

/**
 * Stores image bytes once per SHA-256 hash. Projects reference assets by hash
 * through their AssetRef entries, so duplicates across projects cost nothing.
 */
export class AssetService {
  private urls = new Map<string, string>();

  constructor(
    private readonly db: CbpmDatabase,
    private readonly readDimensions: DimensionReader = browserDimensionReader,
  ) {}

  async put(blob: Blob, meta?: ImageMeta): Promise<AssetInfo> {
    const data = await blob.arrayBuffer();
    const hash = await sha256Hex(data);
    const existing = await this.db.assets.get(hash);
    if (existing) return withoutData(existing);
    const { width, height } = meta ?? (await this.readDimensions(blob));
    const record: AssetRecord = {
      hash,
      data,
      mime: blob.type || 'application/octet-stream',
      bytes: data.byteLength,
      width,
      height,
      ...(meta?.hasAlpha !== undefined && { hasAlpha: meta.hasAlpha }),
      createdAt: new Date().toISOString(),
    };
    await this.db.assets.put(record);
    return withoutData(record);
  }

  async info(hash: string): Promise<AssetInfo | undefined> {
    const record = await this.db.assets.get(hash);
    return record ? withoutData(record) : undefined;
  }

  async getBlob(hash: string): Promise<Blob | undefined> {
    const record = await this.db.assets.get(hash);
    return record ? new Blob([record.data], { type: record.mime }) : undefined;
  }

  /** A cached object URL for the asset, valid until revoke() or gc(). */
  async getUrl(hash: string): Promise<string | undefined> {
    const cached = this.urls.get(hash);
    if (cached) return cached;
    const blob = await this.getBlob(hash);
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    this.urls.set(hash, url);
    return url;
  }

  async putThumbnail(hash: string, blob: Blob): Promise<void> {
    await this.db.thumbnails.put({ hash, data: await blob.arrayBuffer(), mime: blob.type || 'image/png' });
  }

  async getThumbnail(hash: string): Promise<Blob | undefined> {
    const record = await this.db.thumbnails.get(hash);
    return record ? new Blob([record.data], { type: record.mime }) : undefined;
  }

  revoke(hash: string): void {
    const url = this.urls.get(hash);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(hash);
  }

  /** Total stored bytes and count. */
  async usage(): Promise<{ count: number; bytes: number }> {
    let bytes = 0;
    let count = 0;
    await this.db.assets.each((a) => {
      bytes += a.bytes;
      count++;
    });
    return { count, bytes };
  }

  /** Deletes every asset whose hash is not in `keep`. Returns the number deleted. */
  async gc(keep: Set<string>): Promise<number> {
    const unused = (await this.db.assets.toCollection().primaryKeys()).filter((h) => !keep.has(h));
    for (const hash of unused) this.revoke(hash);
    await this.db.assets.bulkDelete(unused);
    await this.db.thumbnails.bulkDelete(unused);
    return unused.length;
  }
}

function withoutData(record: AssetRecord): AssetInfo {
  const { data: _data, ...info } = record;
  return info;
}
