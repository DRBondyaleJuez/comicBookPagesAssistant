/**
 * Off-screen page renderer for exports and thumbnails. It builds the page
 * with the same Konva node builders as the editor, waits for fonts, glyph
 * outlines and full-resolution (adjusted) images, then draws the page tile by
 * tile into one canvas at the requested DPI.
 *
 * Konva and web fonts need the document, so this runs on the main thread; it
 * yields between tiles to keep the page responsive.
 */
import Konva from 'konva';
import { canvasFits, maxDpi, renderArea, tiles, TILE_SIZE, type RenderArea } from '@core/export';
import { flattenElements, type Page, type PageId, type Project } from '@core/model';
import { sfxFace } from '@core/sfx';
import { buildPageScene } from '@canvas/page';
import { ImageLoader, type ImageResolver, type ImageUrlResolver } from '@canvas/images';
import { fontsOf, installTextMeasurer, loadFonts } from '@canvas/text';
import { resetSfxFallbacks } from '@canvas/sfx';
import { getFontOutlines, getFontRegistry, type FontOutlines, type FontRegistry } from '../fonts';

export type ImageFormat = 'png' | 'jpeg' | 'webp';

export interface RenderOptions {
  dpi: number;
  /** Draw the bleed around the trim (default: trim only). */
  includeBleed?: boolean;
  /** Leave out the page color (PNG and WebP only; JPEG always has the page color). */
  transparent?: boolean;
  /** Tile side in px (default 4096). */
  tileSize?: number;
  signal?: AbortSignal;
  /** Called after each tile with the fraction done. */
  onProgress?: (done: number) => void;
}

export interface EncodeOptions extends RenderOptions {
  format?: ImageFormat;
  /** JPEG and WebP quality, 0–1 (default 0.92). */
  quality?: number;
}

export class ExportError extends Error {
  constructor(
    readonly code: 'too-large' | 'missing-page' | 'aborted' | 'encode',
    message: string,
  ) {
    super(message);
  }
}

const MIME: Record<ImageFormat, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };

type OutputCanvas = HTMLCanvasElement | OffscreenCanvas;

function createCanvas(width: number, height: number): OutputCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

export async function encodeCanvas(canvas: OutputCanvas, format: ImageFormat, quality = 0.92): Promise<Blob> {
  const type = MIME[format];
  const blob =
    canvas instanceof HTMLCanvasElement
      ? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
      : await canvas.convertToBlob({ type, quality });
  if (!blob) throw new ExportError('encode', `The browser could not encode ${format.toUpperCase()}`);
  // Browsers fall back to PNG for types they cannot write (WebP in Safari).
  if (blob.type !== type)
    throw new ExportError('encode', `This browser cannot write ${format.toUpperCase()} files`);
  return blob;
}

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export interface PageRendererOptions {
  /** Where image bytes come from (the asset store). */
  resolveUrl: ImageUrlResolver;
  /** Longest image side kept (px). Exports keep full images; thumbnails can use less. */
  maxImageSize?: number;
  /** Memory decoded images may use between pages (bytes, default 256 MB). */
  maxImageBytes?: number;
  fonts?: FontRegistry;
  outlines?: FontOutlines;
}

export class PageRenderer {
  private readonly loader: ImageLoader;
  private readonly fonts: FontRegistry;
  private readonly outlines: FontOutlines;
  private project: Project | null = null;
  private readonly images: ImageResolver = {
    asset: (id) => this.project?.assets[id] ?? null,
    source: (id, adjustments) => {
      const asset = this.project?.assets[id];
      if (!asset) return null;
      const need = { width: asset.width, height: asset.height };
      return adjustments?.length
        ? this.loader.getAdjusted(asset.hash, adjustments, asset.width, need)
        : this.loader.get(asset.hash, need);
    },
    fill: (_target, fill) => fill,
  };

  constructor(options: PageRendererOptions) {
    this.loader = new ImageLoader(options.resolveUrl, () => {}, {
      maxSize: options.maxImageSize ?? Infinity,
      // Images of the page being rendered always stay; others go when over budget.
      maxBytes: options.maxImageBytes ?? 256 * 1024 * 1024,
    });
    this.fonts = options.fonts ?? getFontRegistry();
    this.outlines = options.outlines ?? getFontOutlines();
    installTextMeasurer();
  }

  /** The pixel size a render would have, and whether the browser can draw it. */
  measure(project: Project, options: Pick<RenderOptions, 'dpi' | 'includeBleed'>) {
    const area = renderArea(project.settings, options.dpi, !!options.includeBleed);
    return {
      ...area,
      fits: canvasFits(area.width, area.height),
      maxDpi: maxDpi(project.settings, !!options.includeBleed),
    };
  }

  /** Loads what the page needs to draw: uploaded and web fonts, SFX outlines, images. */
  private async prepare(project: Project, page: Page): Promise<void> {
    this.project = project;
    this.loader.newGeneration();
    await this.fonts.sync(project);
    this.outlines.sync(project);
    const sfx = flattenElements(page.elements).filter((e) => e.type === 'sfx');
    await Promise.all([loadFonts(fontsOf(page.elements)), ...sfx.map((e) => this.outlines.load(sfxFace(e)))]);
    resetSfxFallbacks();
    // Draw once off-screen so every image fill asks for its image, then wait;
    // a second pass starts the adjusted copies of images that just loaded.
    for (let pass = 0; pass < 2; pass++) {
      this.withStage(1, 1, (layer) => {
        layer.add(buildPageScene(project, page, this.images));
        layer.drawScene();
      });
      await this.loader.idle();
    }
  }

  /** A detached one-layer stage at pixel ratio 1, destroyed after `use`. */
  private withStage<T>(width: number, height: number, use: (layer: Konva.Layer, stage: Konva.Stage) => T): T {
    const stage = new Konva.Stage({
      container: document.createElement('div'),
      width,
      height,
      listening: false,
    });
    const layer = new Konva.Layer({ listening: false });
    stage.add(layer);
    layer.getCanvas().setPixelRatio(1);
    try {
      return use(layer, stage);
    } finally {
      stage.destroy();
    }
  }

  /** Renders a page into a canvas at the requested DPI. */
  async renderCanvas(project: Project, pageId: PageId, options: RenderOptions): Promise<OutputCanvas> {
    const page = project.pages[pageId];
    if (!page) throw new ExportError('missing-page', 'This page no longer exists');
    const info = this.measure(project, options);
    if (!info.fits) {
      throw new ExportError(
        'too-large',
        `${info.width} × ${info.height} px is more than the browser can draw; the most for this page is ${info.maxDpi} DPI`,
      );
    }
    await this.prepare(project, page);
    if (options.signal?.aborted) throw new ExportError('aborted', 'Export cancelled');
    return this.draw(project, page, info, options);
  }

  private async draw(
    project: Project,
    page: Page,
    area: RenderArea,
    options: RenderOptions,
  ): Promise<OutputCanvas> {
    const out = createCanvas(area.width, area.height);
    const ctx = out.getContext('2d') as CanvasRenderingContext2D;
    const scene = buildPageScene(project, page, this.images, { transparent: !!options.transparent });
    scene.scale({ x: area.scale, y: area.scale });
    const size = Math.min(options.tileSize ?? TILE_SIZE, Math.max(area.width, area.height));
    const grid = tiles(area.width, area.height, size);
    const stage = new Konva.Stage({
      container: document.createElement('div'),
      width: 1,
      height: 1,
      listening: false,
    });
    const layer = new Konva.Layer({ listening: false });
    stage.add(layer);
    layer.getCanvas().setPixelRatio(1);
    layer.add(scene);
    try {
      for (const [i, tile] of grid.entries()) {
        if (options.signal?.aborted) throw new ExportError('aborted', 'Export cancelled');
        stage.size({ width: tile.width, height: tile.height });
        scene.position({ x: -area.rect.x * area.scale - tile.x, y: -area.rect.y * area.scale - tile.y });
        layer.drawScene();
        ctx.drawImage(
          layer.getCanvas()._canvas,
          0,
          0,
          tile.width,
          tile.height,
          tile.x,
          tile.y,
          tile.width,
          tile.height,
        );
        options.onProgress?.((i + 1) / grid.length);
        if (grid.length > 1) await nextFrame();
      }
    } finally {
      stage.destroy();
    }
    return out;
  }

  /** Renders a page and encodes it as PNG, JPEG or WebP. */
  async renderPage(project: Project, pageId: PageId, options: EncodeOptions): Promise<Blob> {
    const format = options.format ?? 'png';
    const transparent = format !== 'jpeg' && !!options.transparent;
    const canvas = await this.renderCanvas(project, pageId, { ...options, transparent });
    return encodeCanvas(canvas, format, options.quality);
  }

  dispose() {
    this.loader.dispose();
    this.project = null;
  }
}
