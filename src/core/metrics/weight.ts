/** How heavy a comic is: the document, its images and its fonts, by page, chapter and image. */
import { assetUses, type AssetUse } from '../assets';
import { orderedPageIds, type AssetId, type ChapterId, type PageId, type Project } from '../model';

/** UTF-8 length of a string, without TextEncoder. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

export interface PageWeight {
  pageId: PageId;
  /** The page's own data. */
  json: number;
  /** Its share of the images it shows (an image on three pages counts a third on each). */
  images: number;
  total: number;
}

export interface ChapterWeight {
  chapterId: ChapterId;
  title: string;
  pages: number;
  total: number;
}

export interface AssetWeight {
  id: AssetId;
  name: string;
  hash: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  hasAlpha: boolean;
  /** Pages that show it, in reading order. */
  pageIds: PageId[];
  uses: AssetUse[];
  /** Another image in the library is the very same file (counted once). */
  sameFileAs: AssetId | null;
}

export interface ProjectWeight {
  /** Document data plus each stored image and font counted once. */
  total: number;
  json: number;
  images: number;
  fonts: number;
  pages: PageWeight[];
  chapters: ChapterWeight[];
  /** Heaviest first. */
  assets: AssetWeight[];
  unused: AssetWeight[];
  unusedBytes: number;
}

export function projectWeight(project: Project): ProjectWeight {
  const json = utf8Length(JSON.stringify(project));
  const uses = assetUses(project);
  const byAsset = new Map<AssetId, AssetUse[]>();
  for (const u of uses) {
    const list = byAsset.get(u.assetId);
    if (list) list.push(u);
    else byAsset.set(u.assetId, [u]);
  }

  const firstWithHash = new Map<string, AssetId>();
  const assets: AssetWeight[] = Object.values(project.assets).map((a) => {
    const assetUsesList = byAsset.get(a.id) ?? [];
    const sameFileAs = firstWithHash.get(a.hash) ?? null;
    if (!sameFileAs) firstWithHash.set(a.hash, a.id);
    return {
      id: a.id,
      name: a.name,
      hash: a.hash,
      mime: a.mime,
      bytes: a.bytes,
      width: a.width,
      height: a.height,
      hasAlpha: a.hasAlpha,
      pageIds: [...new Set(assetUsesList.map((u) => u.pageId))],
      uses: assetUsesList,
      sameFileAs,
    };
  });
  const images = assets.reduce((n, a) => n + (a.sameFileAs ? 0 : a.bytes), 0);
  const fontHashes = new Map<string, number>();
  for (const f of project.fonts) if (f.source === 'user' && f.hash) fontHashes.set(f.hash, f.bytes ?? 0);
  const fonts = [...fontHashes.values()].reduce((n, b) => n + b, 0);

  // Each stored file's bytes, shared out between the pages that show it.
  const share = new Map<PageId, number>();
  const byHash = new Map<string, Set<PageId>>();
  for (const a of assets) {
    const set = byHash.get(a.hash) ?? new Set<PageId>();
    for (const p of a.pageIds) set.add(p);
    byHash.set(a.hash, set);
  }
  for (const a of assets) {
    if (a.sameFileAs) continue;
    const pages = byHash.get(a.hash)!;
    for (const p of pages) share.set(p, (share.get(p) ?? 0) + a.bytes / pages.size);
  }

  const pages: PageWeight[] = orderedPageIds(project).map((pageId) => {
    const pageJson = utf8Length(JSON.stringify(project.pages[pageId]));
    const imageBytes = Math.round(share.get(pageId) ?? 0);
    return { pageId, json: pageJson, images: imageBytes, total: pageJson + imageBytes };
  });
  const pageTotal = new Map(pages.map((p) => [p.pageId, p.total]));
  const chapters: ChapterWeight[] = project.chapters.map((c) => ({
    chapterId: c.id as ChapterId,
    title: c.title,
    pages: c.pageIds.length,
    total: c.pageIds.reduce((n, id) => n + (pageTotal.get(id) ?? 0), 0),
  }));

  // An image is unused when neither it nor another copy of the same file is shown.
  const unused = assets.filter((a) => !byHash.get(a.hash)!.size);
  const unusedBytes = unused.reduce((n, a) => n + (a.sameFileAs ? 0 : a.bytes), 0);
  return {
    total: json + images + fonts,
    json,
    images,
    fonts,
    pages,
    chapters,
    assets: assets.sort((a, b) => b.bytes - a.bytes),
    unused,
    unusedBytes,
  };
}

export type WeightLevel = 'light' | 'heavy' | 'very-heavy';

/** Sizes past which a comic gets slow to save, back up and send. */
export const HEAVY_BYTES = 200 * 1024 ** 2;
export const VERY_HEAVY_BYTES = 1024 ** 3;

export function weightLevel(bytes: number): WeightLevel {
  if (bytes >= VERY_HEAVY_BYTES) return 'very-heavy';
  return bytes >= HEAVY_BYTES ? 'heavy' : 'light';
}

/** A short stable hash of a string (FNV-1a, 53 bits), for cache keys. */
export function hashString(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return ((h2 >>> 0) & 0x1fffff).toString(36) + (h1 >>> 0).toString(36);
}

/** Changes whenever anything that affects how a page looks changes (its data, the page size, its images). */
export function pageContentKey(project: Project, pageId: PageId): string {
  const page = project.pages[pageId];
  if (!page) return '';
  const text = JSON.stringify(page);
  const hashes = Object.values(project.assets)
    .filter((a) => text.includes(a.id))
    .map((a) => a.hash)
    .sort();
  return hashString(
    `${text}|${JSON.stringify(project.settings)}|${hashes.join(',')}|${JSON.stringify(project.fonts)}`,
  );
}
