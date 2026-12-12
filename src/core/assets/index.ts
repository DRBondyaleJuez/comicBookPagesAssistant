import { boundingBox, elementBounds, polygonContains } from '../geometry';
import { computePanels } from '../layout/style';
import {
  bleedRect,
  findElement,
  flattenElements,
  orderedPageIds,
  type AssetId,
  type AssetRef,
  type Element,
  type Fill,
  type ImageFill,
  type ImageTarget,
  type PageId,
  type PanelId,
  type Project,
  type ProjectSettings,
  type Rect,
} from '../model';

/** Where an image is used: a panel, a shape, balloon or text box fill, an SFX pattern, a free image element or a page background. */
export type AssetUseKind = 'panel' | 'shape' | 'balloon' | 'text' | 'sfx' | 'image' | 'background';

export interface AssetUse {
  assetId: AssetId;
  pageId: PageId;
  kind: AssetUseKind;
  /** The panel or element id; the page id for backgrounds. */
  targetId: string;
  /** The frame the image covers, in mm. */
  frame: { width: number; height: number };
  /** The fill's scale relative to "cover" (1 = just fills the frame). */
  scale: number;
}

interface Size {
  width: number;
  height: number;
}

const imageOf = (fill: Fill): ImageFill | null => (fill.type === 'image' ? fill.image : null);

/** Every place an asset is used in the project, page by page in reading order. */
export function assetUses(project: Project): AssetUse[] {
  const uses: AssetUse[] = [];
  const add = (
    pageId: PageId,
    kind: AssetUseKind,
    targetId: string,
    frame: Size,
    image: ImageFill | null,
  ) => {
    if (image) uses.push({ assetId: image.assetId, pageId, kind, targetId, frame, scale: image.scale });
  };
  for (const pageId of orderedPageIds(project)) {
    const page = project.pages[pageId];
    if (!page) continue;
    const bleed = bleedRect(project.settings);
    add(pageId, 'background', pageId, bleed, imageOf(page.background));
    const panels = new Map(page.layout.panels.map((p) => [p.id, p]));
    for (const shape of computePanels(page.layout, project.settings)) {
      const panel = panels.get(shape.id);
      if (panel) add(pageId, 'panel', panel.id, boundingBox(shape.polygon), imageOf(panel.fill));
    }
    for (const e of flattenElements(page.elements)) {
      if (e.type === 'image') add(pageId, 'image', e.id, e, e.image);
      else if (e.type === 'shape') add(pageId, 'shape', e.id, e, imageOf(e.fill));
      else if (e.type === 'balloon' || e.type === 'text') add(pageId, e.type, e.id, e, imageOf(e.fill));
      else if (e.type === 'sfx' && e.fill.type === 'pattern') {
        // One tile is the frame the image covers.
        const asset = project.assets[e.fill.assetId];
        const tile = {
          width: e.fill.size,
          height: asset ? (e.fill.size * asset.height) / asset.width : e.fill.size,
        };
        uses.push({ assetId: e.fill.assetId, pageId, kind: 'sfx', targetId: e.id, frame: tile, scale: 1 });
      }
    }
  }
  return uses;
}

/** Uses grouped by asset; assets that are not used have no entry. */
export function assetUsage(project: Project): Map<AssetId, AssetUse[]> {
  const usage = new Map<AssetId, AssetUse[]>();
  for (const use of assetUses(project)) {
    const list = usage.get(use.assetId);
    if (list) list.push(use);
    else usage.set(use.assetId, [use]);
  }
  return usage;
}

/** Assets no page uses. */
export function unusedAssetIds(project: Project): AssetId[] {
  const usage = assetUsage(project);
  return Object.keys(project.assets).filter((id) => !usage.has(id as AssetId)) as AssetId[];
}

/** Millimetres per image pixel when the image just covers the frame. */
export function coverMmPerPx(image: Size, frame: Size): number {
  return Math.max(frame.width / image.width, frame.height / image.height);
}

/** Printed resolution of an image in one use, in pixels per inch. */
export function effectiveDpi(image: Size, use: Pick<AssetUse, 'frame' | 'scale'>): number {
  return 25.4 / (coverMmPerPx(image, use.frame) * use.scale);
}

/** The lowest printed resolution across uses, or null when the asset is not used. */
export function minEffectiveDpi(image: Size, uses: readonly AssetUse[]): number | null {
  if (!uses.length) return null;
  return Math.min(...uses.map((u) => effectiveDpi(image, u)));
}

/** Below this, print quality suffers visibly; below the project DPI it is merely soft. */
export const LOW_DPI = 150;

export type DpiQuality = 'good' | 'fair' | 'low';

export function dpiQuality(dpi: number, settings: Pick<ProjectSettings, 'dpi'>): DpiQuality {
  if (dpi < LOW_DPI) return 'low';
  return dpi < settings.dpi ? 'fair' : 'good';
}

export interface DownscaleSuggestion {
  width: number;
  height: number;
  /** Estimated bytes saved. */
  saves: number;
}

/** An image counts as oversized when it has at least this many times the pixels it needs (per side). */
export const OVERSIZE_FACTOR = 1.5;

/**
 * How far an asset could be downscaled and still print at the project DPI:
 * big enough to cover the whole page with its bleed, and every current use.
 * Null when the image is not much larger than that.
 */
export function downscaleSuggestion(
  asset: Pick<AssetRef, 'width' | 'height' | 'bytes'>,
  settings: Pick<ProjectSettings, 'dpi' | 'width' | 'height' | 'bleed'>,
  uses: readonly AssetUse[] = [],
): DownscaleSuggestion | null {
  const page = bleedRect(settings as ProjectSettings);
  const pxPerMm = settings.dpi / 25.4;
  const needed = { width: page.width * pxPerMm, height: page.height * pxPerMm };
  let scale = Math.max(needed.width / asset.width, needed.height / asset.height);
  for (const use of uses) scale = Math.max(scale, settings.dpi / effectiveDpi(asset, use));
  if (scale * OVERSIZE_FACTOR > 1) return null;
  const width = Math.max(1, Math.round(asset.width * scale));
  const height = Math.max(1, Math.round(asset.height * scale));
  return {
    width,
    height,
    saves: Math.round(asset.bytes * (1 - (width * height) / (asset.width * asset.height))),
  };
}

/** The box an image target's fill covers (before the target's rotation), and that rotation. */
export interface ImageFrame {
  frame: Rect;
  rotation: number;
}

/** The frame of an image target on a page, or null if the target is gone. */
export function imageTargetFrame(project: Project, pageId: PageId, target: ImageTarget): ImageFrame | null {
  const page = project.pages[pageId];
  if (!page) return null;
  if (target.kind === 'background') return { frame: bleedRect(project.settings), rotation: 0 };
  if (target.kind === 'panel') {
    const shape = computePanels(page.layout, project.settings).find((s) => s.id === target.id);
    return shape ? { frame: boundingBox(shape.polygon), rotation: 0 } : null;
  }
  const found = findElement(page.elements, target.id)?.element;
  if (found?.type !== target.kind) return null;
  return {
    frame: { x: found.x, y: found.y, width: found.width, height: found.height },
    rotation: found.rotation,
  };
}

/** The fill an image target currently has, or null if the target is gone. */
export function imageTargetFill(project: Project, pageId: PageId, target: ImageTarget): Fill | null {
  const page = project.pages[pageId];
  if (!page) return null;
  if (target.kind === 'background') return page.background;
  if (target.kind === 'panel') return page.layout.panels.find((p) => p.id === target.id)?.fill ?? null;
  const found = findElement(page.elements, target.id)?.element;
  if (target.kind === 'image') return found?.type === 'image' ? { type: 'image', image: found.image } : null;
  return found?.type === 'shape' ? found.fill : null;
}

export const sameImageTarget = (a: ImageTarget | null, b: ImageTarget | null) =>
  !!a && !!b && a.kind === b.kind && (a.kind === 'background' || a.id === (b as { id: string }).id);

/** A panel a floating image could break out of, with its number in layout order. */
export interface BreakOutCandidate {
  id: PanelId;
  number: number;
  /** Area (mm²) the image's bounds share with the panel's bounds. */
  overlap: number;
}

/** Panels a floating image overlaps: the one under its center first, then the most overlapped. */
export function breakOutCandidates(project: Project, pageId: PageId, e: Element): BreakOutCandidate[] {
  const page = project.pages[pageId];
  if (!page) return [];
  const b = elementBounds(e);
  const center = { x: e.x + e.width / 2, y: e.y + e.height / 2 };
  return computePanels(page.layout, project.settings)
    .map((shape, i) => {
      const r = boundingBox(shape.polygon);
      const w = Math.min(b.x + b.width, r.x + r.width) - Math.max(b.x, r.x);
      const h = Math.min(b.y + b.height, r.y + r.height) - Math.max(b.y, r.y);
      const under = polygonContains(shape.polygon, center);
      return { id: shape.id, number: i + 1, overlap: w > 0 && h > 0 ? w * h : 0, under };
    })
    .filter((c) => c.overlap > 0)
    .sort((a, b) => Number(b.under) - Number(a.under) || b.overlap - a.overlap)
    .map(({ under: _under, ...c }) => c);
}
