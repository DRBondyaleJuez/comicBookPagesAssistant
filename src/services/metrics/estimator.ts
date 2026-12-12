/** Export size estimates from low-resolution sample renders, cached per page content. */
import {
  CBZ_OVERHEAD,
  PDF_OVERHEAD,
  cbpmEstimate,
  estimateImages,
  pageContentKey,
  pagePixels,
  samplePages,
  type ProjectWeight,
  type SizeSample,
} from '@core/metrics';
import { orderedPageIds, type PageId, type Project } from '@core/model';
import { encodeCanvas, type PageRenderer } from '../export/render';

/** The two sample resolutions. */
const LOW_DPI = 24;
const HIGH_DPI = 48;
/** JPEG quality used for the JPG, PDF and CBZ estimates. */
export const ESTIMATE_QUALITY = 0.9;

export interface PageSamples {
  png: SizeSample;
  jpeg: SizeSample;
}

export type EstimateKind = 'cbpm' | 'png' | 'jpeg' | 'webp' | 'pdf' | 'cbz';

export interface ExportEstimate {
  kind: EstimateKind;
  dpi: number | null;
  bytes: number;
}

export interface EstimateRequest {
  kind: EstimateKind;
  dpi: number;
  bleed?: boolean;
  /** JPEG quality for this row (default 0.9); scales the JPEG sample roughly. */
  quality?: number;
  /** How PDF and CBZ store pages (default JPEG). */
  pageImage?: 'jpeg' | 'png';
}

/** WebP is usually about this share of the JPEG at the same quality. */
const WEBP_RATIO = 0.75;

export class ExportEstimator {
  private readonly cache = new Map<string, PageSamples>();

  constructor(private readonly renderer: PageRenderer) {}

  /** Samples up to four pages spread through the comic (cached by page content). */
  async sample(project: Project, signal?: AbortSignal): Promise<PageSamples[]> {
    const ids = samplePages(orderedPageIds(project), 4);
    const out: PageSamples[] = [];
    for (const id of ids) {
      if (signal?.aborted) break;
      out.push(await this.samplePage(project, id));
    }
    return out;
  }

  private async samplePage(project: Project, pageId: PageId): Promise<PageSamples> {
    const key = pageContentKey(project, pageId);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const measure = async (dpi: number) => {
      const canvas = await this.renderer.renderCanvas(project, pageId, { dpi });
      const pixels = canvas.width * canvas.height;
      const [png, jpeg] = await Promise.all([
        encodeCanvas(canvas, 'png'),
        encodeCanvas(canvas, 'jpeg', ESTIMATE_QUALITY),
      ]);
      return { pixels, png: png.size, jpeg: jpeg.size };
    };
    const low = await measure(LOW_DPI);
    const high = await measure(HIGH_DPI);
    const samples: PageSamples = {
      png: { low: { pixels: low.pixels, bytes: low.png }, high: { pixels: high.pixels, bytes: high.png } },
      jpeg: { low: { pixels: low.pixels, bytes: low.jpeg }, high: { pixels: high.pixels, bytes: high.jpeg } },
    };
    this.cache.set(key, samples);
    return samples;
  }
}

/** Turns samples into a size for one export choice. */
export function estimateExport(
  project: Project,
  weight: Pick<ProjectWeight, 'json' | 'images' | 'fonts'>,
  samples: readonly PageSamples[],
  request: EstimateRequest,
): number {
  if (request.kind === 'cbpm') return cbpmEstimate(weight);
  const pages = orderedPageIds(project).length;
  const pixels = pagePixels(project.settings, request.dpi, !!request.bleed);
  const png = estimateImages(
    samples.map((s) => s.png),
    pages,
    pixels,
  );
  // Rough quality scaling around the sampled 0.9: lower quality, smaller files.
  const q = request.quality ?? ESTIMATE_QUALITY;
  const jpegScale = Math.pow(2, (q - ESTIMATE_QUALITY) * 8);
  const jpeg = Math.round(
    estimateImages(
      samples.map((s) => s.jpeg),
      pages,
      pixels,
    ) * jpegScale,
  );
  switch (request.kind) {
    case 'png':
      return png;
    case 'jpeg':
      return jpeg;
    case 'webp':
      return Math.round(jpeg * WEBP_RATIO);
    case 'pdf':
      return (request.pageImage === 'png' ? png : jpeg) + PDF_OVERHEAD.file + PDF_OVERHEAD.page * pages;
    case 'cbz':
      return (request.pageImage === 'png' ? png : jpeg) + CBZ_OVERHEAD.file + CBZ_OVERHEAD.page * pages;
  }
}
