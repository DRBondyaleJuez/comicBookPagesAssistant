/** One-click ways to make a comic lighter, each with what it is expected to save. */
import { downscaleSuggestion } from '../assets';
import { flattenElements, type AssetId, type ImageTarget, type PageId, type Project } from '../model';
import type { ProjectWeight } from './weight';

/** Rough size of a JPEG (quality 0.9) of drawn or painted art, in bytes per pixel. */
export const JPEG_BYTES_PER_PIXEL = 0.35;
/** Converting is suggested when it saves at least this share and this many bytes. */
const MIN_SAVING_SHARE = 0.3;
const MIN_SAVING_BYTES = 200 * 1024;
/** An adjustment stack this long is worth baking into the image. */
export const HEAVY_STACK = 4;

export interface BakeTarget {
  pageId: PageId;
  target: ImageTarget;
  assetId: AssetId;
  adjustments: number;
}

export type WeightSuggestion =
  | { kind: 'removeUnused'; assetIds: AssetId[]; saves: number }
  | { kind: 'downscale'; assetIds: AssetId[]; saves: number }
  | { kind: 'toJpeg'; assetIds: AssetId[]; saves: number }
  | { kind: 'bake'; targets: BakeTarget[]; saves: 0 };

/** Estimated size of an opaque image saved as JPEG. */
export function jpegEstimate(width: number, height: number): number {
  return Math.round(width * height * JPEG_BYTES_PER_PIXEL);
}

export function weightSuggestions(project: Project, weight: ProjectWeight): WeightSuggestion[] {
  const out: WeightSuggestion[] = [];
  const unused = new Set(weight.unused.map((a) => a.id));
  if (unused.size) out.push({ kind: 'removeUnused', assetIds: [...unused], saves: weight.unusedBytes });

  const used = weight.assets.filter((a) => !unused.has(a.id) && !a.sameFileAs);
  const shrink = used.flatMap((a) => {
    const s = downscaleSuggestion(a, project.settings, a.uses);
    return s ? [{ id: a.id, saves: s.saves }] : [];
  });
  if (shrink.length) {
    out.push({
      kind: 'downscale',
      assetIds: shrink.map((s) => s.id),
      saves: shrink.reduce((n, s) => n + s.saves, 0),
    });
  }

  const shrunk = new Set(shrink.map((s) => s.id));
  const convert = used.flatMap((a) => {
    if (a.mime !== 'image/png' || a.hasAlpha || shrunk.has(a.id)) return [];
    const saves = a.bytes - jpegEstimate(a.width, a.height);
    return saves >= MIN_SAVING_BYTES && saves >= a.bytes * MIN_SAVING_SHARE ? [{ id: a.id, saves }] : [];
  });
  if (convert.length) {
    out.push({
      kind: 'toJpeg',
      assetIds: convert.map((c) => c.id),
      saves: convert.reduce((n, c) => n + c.saves, 0),
    });
  }

  const targets = heavyStacks(project);
  if (targets.length) out.push({ kind: 'bake', targets, saves: 0 });
  return out;
}

/** Images whose adjustment stack is long enough to slow drawing and export down. */
export function heavyStacks(project: Project, min = HEAVY_STACK): BakeTarget[] {
  const out: BakeTarget[] = [];
  for (const [pageId, page] of Object.entries(project.pages) as [PageId, Project['pages'][PageId]][]) {
    const add = (
      target: ImageTarget,
      fill: { type: string; image?: { assetId: AssetId; adjustments: unknown[] } },
    ) => {
      if (fill.type === 'image' && fill.image && fill.image.adjustments.length >= min) {
        out.push({ pageId, target, assetId: fill.image.assetId, adjustments: fill.image.adjustments.length });
      }
    };
    add({ kind: 'background' }, page.background);
    for (const panel of page.layout.panels) add({ kind: 'panel', id: panel.id }, panel.fill);
    for (const e of flattenElements(page.elements)) {
      if (e.type === 'image') add({ kind: 'image', id: e.id }, { type: 'image', image: e.image });
      else if (e.type === 'shape' || e.type === 'balloon') add({ kind: 'shape', id: e.id }, e.fill);
    }
  }
  return out;
}

/** Bits that differ between two hex fingerprints of the same length. */
export function hammingDistance(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 4) {
    let x = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16);
    while (x) {
      d += x & 1;
      x >>>= 1;
    }
  }
  return d;
}

/** Fingerprints closer than this (of 64 bits) look like the same picture. */
export const SIMILAR_BITS = 6;

/**
 * Groups of different files that look alike: same pixel size and nearly the
 * same perceptual fingerprint (by file hash). Identical files are not listed;
 * they are stored once already.
 */
export function similarAssets(
  assets: readonly Pick<ProjectWeight['assets'][number], 'id' | 'hash' | 'width' | 'height' | 'sameFileAs'>[],
  fingerprints: ReadonlyMap<string, string>,
): AssetId[][] {
  const groups: AssetId[][] = [];
  const placed = new Set<AssetId>();
  const list = assets.filter((a) => !a.sameFileAs && fingerprints.has(a.hash));
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    if (placed.has(a.id)) continue;
    const group = [a.id];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      if (placed.has(b.id) || b.width !== a.width || b.height !== a.height) continue;
      if (hammingDistance(fingerprints.get(a.hash)!, fingerprints.get(b.hash)!) <= SIMILAR_BITS) {
        group.push(b.id);
        placed.add(b.id);
      }
    }
    if (group.length > 1) {
      placed.add(a.id);
      groups.push(group);
    }
  }
  return groups;
}
