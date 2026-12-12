import { downscaleSuggestion, imageTargetFill } from '@core/assets';
import { addAssets, replaceAsset, setImageFill } from '@core/commands';
import {
  bleedRect,
  newId,
  type Adjustment,
  type AssetId,
  type AssetRef,
  type ImageTarget,
  type PageId,
  type ProjectSettings,
} from '@core/model';
import { getImageProcessor, importType, prepareImage, type ImageProcessor } from '@services/assets';
import { getImagingPipeline } from '@services/imaging';
import { AssetService, getDatabase, isQuotaError } from '@services/storage';
import { toasts } from '../components';
import { formatBytes } from '../lib/format';
import type { DocumentState } from './document.svelte';

/** Pixels on the long side of the full page (with bleed) at the project DPI. */
export function pageLongSidePx(settings: ProjectSettings): number {
  const page = bleedRect(settings);
  return Math.round((Math.max(page.width, page.height) / 25.4) * settings.dpi);
}

/** Image files among dropped or pasted files. */
export function imageFiles(files: Iterable<File> | ArrayLike<File> | null | undefined): File[] {
  return files ? Array.from(files as ArrayLike<File>).filter((f) => importType(f) !== null) : [];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Bridges the project's asset references and the stored image bytes:
 * imports files, keeps thumbnail URLs and downscales oversized images.
 */
export class AssetManager {
  /** Object URLs of thumbnails by asset hash. */
  thumbs = $state<Record<string, string>>({});
  // Plain bookkeeping of thumbnails already asked for; nothing renders from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private requested = new Set<string>();

  constructor(
    private readonly service: AssetService = new AssetService(getDatabase()),
    private readonly processor: ImageProcessor = getImageProcessor(),
  ) {}

  /** The thumbnail URL for an asset; loads (or rebuilds) it in the background on first use. */
  thumbnailUrl(hash: string): string | undefined {
    const url = this.thumbs[hash];
    if (!url && !this.requested.has(hash)) {
      this.requested.add(hash);
      void this.loadThumbnail(hash);
    }
    return url;
  }

  private async loadThumbnail(hash: string) {
    try {
      let thumb = await this.service.getThumbnail(hash);
      if (!thumb) {
        const blob = await this.service.getBlob(hash);
        if (!blob) return;
        thumb = (await this.processor.analyze(blob)).thumbnail;
        await this.service.putThumbnail(hash, thumb);
      }
      this.thumbs[hash] = URL.createObjectURL(thumb);
    } catch {
      // Missing or unreadable bytes: the card shows a placeholder.
    }
  }

  /** A URL of the full image, for drawing it. */
  imageUrl(hash: string): Promise<string | undefined> {
    return this.service.getUrl(hash);
  }

  /** Stores an image file's bytes and thumbnail, without adding it to a project. Throws if it can't be read. */
  async store(file: File, settings: ProjectSettings): Promise<Omit<AssetRef, 'id' | 'createdAt'>> {
    const prepared = await prepareImage(file, this.processor, pageLongSidePx(settings));
    const info = await this.service.put(prepared.blob, prepared);
    await this.service.putThumbnail(info.hash, prepared.thumbnail);
    return {
      hash: info.hash,
      name: prepared.name,
      mime: info.mime,
      bytes: info.bytes,
      width: info.width,
      height: info.height,
      hasAlpha: info.hasAlpha ?? prepared.hasAlpha,
    };
  }

  /**
   * Imports image files into the project's library as one undo step, with a
   * progress toast. Images already in the project are reused, not duplicated.
   * Returns the assets for the files, in order.
   */
  async importFiles(doc: DocumentState, files: File[]): Promise<AssetRef[]> {
    const images = imageFiles(files);
    const skipped = files.length - images.length;
    if (!images.length) {
      if (skipped)
        toasts.show('Only PNG, JPG, WebP, GIF and SVG images can be imported', { kind: 'warning' });
      return [];
    }
    const settings = doc.project.settings;
    const progress =
      images.length > 1 ? toasts.show(`Importing 1 of ${images.length} images…`, { timeoutMs: 0 }) : null;
    const result: AssetRef[] = [];
    const added: AssetRef[] = [];
    const failed: string[] = [];
    let unstored = 0;
    try {
      for (const [i, file] of images.entries()) {
        if (progress) toasts.update(progress, `Importing ${i + 1} of ${images.length} images…`);
        try {
          const stored = await this.store(file, settings);
          const existing =
            Object.values(doc.project.assets).find((a) => a.hash === stored.hash) ??
            added.find((a) => a.hash === stored.hash);
          if (existing) {
            result.push(existing);
            continue;
          }
          const ref: AssetRef = {
            ...stored,
            id: newId('asset'),
            // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a timestamp, not state
            createdAt: new Date().toISOString(),
          };
          added.push(ref);
          result.push(ref);
        } catch (err) {
          // Without room for this one there is none for the rest; the weight dashboard says what to do.
          if (isQuotaError(err)) {
            unstored = images.length - i;
            break;
          }
          failed.push(file.name || 'pasted image');
        }
      }
    } finally {
      if (progress) toasts.dismiss(progress);
    }
    if (added.length) doc.run(addAssets, { assets: added });
    const imported = added.filter((a) => doc.project.assets[a.id]);
    if (imported.length) toasts.show(`Imported ${plural(imported.length, 'image')}`, { kind: 'success' });
    else if (result.length && !failed.length && !unstored) toasts.show('Already in the library');
    if (failed.length) toasts.show(`Couldn't read ${failed.join(', ')}`, { kind: 'error' });
    if (unstored) toasts.show(`No room in this browser for ${plural(unstored, 'image')}`, { kind: 'error' });
    if (skipped) toasts.show(`Skipped ${plural(skipped, 'file')} that are not images`, { kind: 'warning' });
    this.offerDownscale(doc, imported);
    return result.filter((a) => doc.project.assets[a.id]);
  }

  /** After an import, offers to shrink images far bigger than the page needs. */
  private offerDownscale(doc: DocumentState, assets: AssetRef[]) {
    const settings = doc.project.settings;
    const big = assets
      .map((a) => ({ a, s: downscaleSuggestion(a, settings) }))
      .filter((x): x is { a: AssetRef; s: NonNullable<typeof x.s> } => x.s !== null);
    if (!big.length) return;
    const saves = big.reduce((n, x) => n + x.s.saves, 0);
    const label =
      big.length === 1
        ? `Downscale to ${big[0]!.s.width} × ${big[0]!.s.height} px (saves ${formatBytes(saves)})`
        : `Downscale ${big.length} images (saves ${formatBytes(saves)})`;
    toasts.show(
      big.length === 1
        ? `${big[0]!.a.name} is much larger than the page needs at ${settings.dpi} DPI`
        : `${big.length} images are much larger than the page needs at ${settings.dpi} DPI`,
      {
        kind: 'info',
        timeoutMs: 15000,
        action: {
          label,
          run: () =>
            void this.downscale(
              doc,
              big.map((x) => x.a.id),
            ),
        },
      },
    );
  }

  /** Resamples images to what the project needs (keeping every use sharp), as one undo step. */
  async downscale(
    doc: DocumentState,
    ids: AssetId[],
    uses?: Map<AssetId, import('@core/assets').AssetUse[]>,
  ) {
    const progress = toasts.show(`Downscaling ${plural(ids.length, 'image')}…`, { timeoutMs: 0 });
    const changes: { id: AssetId; data: Parameters<typeof replaceAsset.apply>[1]['data'] }[] = [];
    let saved = 0;
    try {
      for (const id of ids) {
        const asset = doc.project.assets[id];
        if (!asset) continue;
        const target = downscaleSuggestion(asset, doc.project.settings, uses?.get(id) ?? []);
        const blob = target && (await this.service.getBlob(asset.hash));
        if (!target || !blob) continue;
        const small = await this.processor.resize(blob, target.width, target.height);
        const analyzed = await this.processor.analyze(small);
        const info = await this.service.put(small, {
          width: target.width,
          height: target.height,
          hasAlpha: asset.hasAlpha,
        });
        await this.service.putThumbnail(info.hash, analyzed.thumbnail);
        saved += Math.max(0, asset.bytes - info.bytes);
        changes.push({
          id,
          data: {
            hash: info.hash,
            mime: info.mime,
            bytes: info.bytes,
            width: info.width,
            height: info.height,
            hasAlpha: asset.hasAlpha,
          },
        });
      }
    } catch {
      toasts.show('Downscaling failed', { kind: 'error' });
    } finally {
      toasts.dismiss(progress);
    }
    if (!changes.length) return;
    doc.transaction(changes.length > 1 ? `Downscale ${changes.length} images` : 'Downscale image', (tx) => {
      for (const c of changes) tx.run(replaceAsset, { ...c, reason: 'downscale' });
    });
    toasts.show(`Downscaled ${plural(changes.length, 'image')}, saved ${formatBytes(saved)}`, {
      kind: 'success',
    });
  }

  /** Re-encodes opaque PNGs as JPEG (quality 0.92), as one undo step. Keeps only files that get smaller. */
  async convertToJpeg(doc: DocumentState, ids: AssetId[]) {
    const progress = toasts.show(`Converting ${plural(ids.length, 'image')}…`, { timeoutMs: 0 });
    const changes: { id: AssetId; data: Parameters<typeof replaceAsset.apply>[1]['data'] }[] = [];
    let saved = 0;
    try {
      for (const id of ids) {
        const asset = doc.project.assets[id];
        if (!asset || asset.hasAlpha) continue;
        const blob = await this.service.getBlob(asset.hash);
        if (!blob) continue;
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, bitmap.width, bitmap.height);
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
        if (jpeg.size >= asset.bytes) continue;
        const analyzed = await this.processor.analyze(jpeg);
        const info = await this.service.put(jpeg, {
          width: asset.width,
          height: asset.height,
          hasAlpha: false,
        });
        await this.service.putThumbnail(info.hash, analyzed.thumbnail);
        saved += asset.bytes - info.bytes;
        changes.push({
          id,
          data: {
            hash: info.hash,
            mime: info.mime,
            bytes: info.bytes,
            width: info.width,
            height: info.height,
            hasAlpha: false,
          },
        });
      }
    } catch {
      toasts.show('Converting failed', { kind: 'error' });
    } finally {
      toasts.dismiss(progress);
    }
    if (!changes.length) {
      toasts.show('JPEG would not make these images smaller');
      return;
    }
    doc.transaction(
      changes.length > 1 ? `Convert ${changes.length} images to JPG` : 'Convert image to JPG',
      (tx) => {
        for (const c of changes) tx.run(replaceAsset, { ...c, reason: 'convert' });
      },
    );
    toasts.show(`Converted ${plural(changes.length, 'image')} to JPG, saved ${formatBytes(saved)}`, {
      kind: 'success',
    });
  }

  /** The full-size image of an asset, decoded with straight alpha (for editing pixels). */
  async decode(hash: string): Promise<ImageBitmap | undefined> {
    const blob = await this.service.getBlob(hash);
    return blob ? createImageBitmap(blob, { premultiplyAlpha: 'none' }) : undefined;
  }

  /**
   * Renders an adjustment stack into a new PNG asset (with alpha) and points
   * the target at it, without adjustments, as one undo step. The original asset
   * stays in the library.
   */
  async bake(
    doc: DocumentState,
    pageId: PageId,
    target: ImageTarget,
    adjustments: readonly Adjustment[],
  ): Promise<AssetRef | undefined> {
    const current = imageTargetFill(doc.project, pageId, target);
    const fill = current?.type === 'image' ? current.image : null;
    const asset = fill && doc.project.assets[fill.assetId];
    if (!fill || !asset) return undefined;
    const progress = toasts.show('Baking image…', { timeoutMs: 0 });
    try {
      const source = await this.decode(asset.hash);
      if (!source) throw new Error('missing');
      const { width, height } = source;
      const result = await getImagingPipeline().renderUncached({
        hash: asset.hash,
        source,
        adjustments,
        width,
        height,
        sourceWidth: width,
      });
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')!.drawImage(result, 0, 0);
      if (result !== source) result.close();
      source.close();
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const analyzed = await this.processor.analyze(blob);
      const info = await this.service.put(blob, { width, height, hasAlpha: analyzed.hasAlpha });
      await this.service.putThumbnail(info.hash, analyzed.thumbnail);
      const existing = Object.values(doc.project.assets).find((a) => a.hash === info.hash);
      const ref: AssetRef = existing ?? {
        id: newId('asset'),
        hash: info.hash,
        name: `${asset.name} (edited)`,
        mime: info.mime,
        bytes: info.bytes,
        width: info.width,
        height: info.height,
        hasAlpha: analyzed.hasAlpha,
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a timestamp, not state
        createdAt: new Date().toISOString(),
      };
      doc.transaction('Bake image', (tx) => {
        if (!existing) tx.run(addAssets, { assets: [ref] });
        tx.run(setImageFill, { pageId, target, image: { ...fill, assetId: ref.id, adjustments: [] } });
      });
      toasts.show(`Saved ${ref.name} to the library`, { kind: 'success' });
      return ref;
    } catch {
      toasts.show('Baking the image failed', { kind: 'error' });
      return undefined;
    } finally {
      toasts.dismiss(progress);
    }
  }

  /** Swaps an asset's image for a new file; every use keeps its framing. */
  async replace(doc: DocumentState, id: AssetId, file: File) {
    if (!doc.project.assets[id]) return;
    try {
      const prepared = await prepareImage(file, this.processor, pageLongSidePx(doc.project.settings));
      const info = await this.service.put(prepared.blob, prepared);
      await this.service.putThumbnail(info.hash, prepared.thumbnail);
      doc.run(replaceAsset, {
        id,
        reason: 'replace',
        data: {
          hash: info.hash,
          mime: info.mime,
          bytes: info.bytes,
          width: info.width,
          height: info.height,
          hasAlpha: info.hasAlpha ?? prepared.hasAlpha,
        },
      });
      toasts.show('Image replaced', { kind: 'success' });
    } catch {
      toasts.show(`Couldn't read ${file.name}`, { kind: 'error' });
    }
  }
}

let shared: AssetManager | null = null;

export function getAssetManager(): AssetManager {
  shared ??= new AssetManager();
  return shared;
}
