import type { Adjustment } from '@core/model';
import { activeAdjustments, adjustmentsKey } from '@core/imaging';
import { cpuRender } from './cpu';
import { WebGLAdjuster } from './webgl';

export interface RenderRequest {
  /** Identifies the source pixels (the asset hash). */
  hash: string;
  source: ImageBitmap;
  adjustments: readonly Adjustment[];
  /** Output size; the source is resampled to it. */
  width: number;
  height: number;
  /** Width of the original asset, so radii scale with the output size. */
  sourceWidth: number;
}

type Engine = 'webgl' | 'cpu';

/**
 * Turns an image and an adjustment stack into an adjusted bitmap: on the GPU
 * when WebGL2 works, otherwise with the CPU reference in a Worker. Results are
 * cached by (asset hash, adjustments, size), so the canvas can ask every frame.
 */
export class ImagingPipeline {
  private gpu: WebGLAdjuster | null | undefined;
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextId = 1;
  private readonly waiting = new Map<number, (r: { result?: ImageBitmap; error?: string }) => void>();
  private readonly cache = new Map<string, ImageBitmap>();
  private readonly inflight = new Map<string, Promise<ImageBitmap>>();

  private bytes = 0;

  constructor(
    /** Memory the cached bitmaps may use (4 bytes per pixel). */
    private readonly maxBytes = 256 * 1024 * 1024,
    private readonly prefer: Engine = 'webgl',
  ) {}

  static key(r: Pick<RenderRequest, 'hash' | 'adjustments' | 'width' | 'height'>): string {
    return `${r.hash}|${r.width}x${r.height}|${adjustmentsKey(r.adjustments)}`;
  }

  /** A finished result, or null if it still has to be rendered. */
  peek(r: Pick<RenderRequest, 'hash' | 'adjustments' | 'width' | 'height'>): ImageBitmap | null {
    const key = ImagingPipeline.key(r);
    const hit = this.cache.get(key);
    if (!hit) return null;
    // Most recently used goes last.
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  /** Renders (or reuses) the adjusted bitmap. Without active adjustments it is the source itself. */
  render(r: RenderRequest): Promise<ImageBitmap> {
    if (!activeAdjustments(r.adjustments).length) return Promise.resolve(r.source);
    const key = ImagingPipeline.key(r);
    const hit = this.peek(r);
    if (hit) return Promise.resolve(hit);
    let job = this.inflight.get(key);
    if (!job) {
      job = this.process(r).then((bitmap) => {
        this.inflight.delete(key);
        this.store(key, bitmap);
        return bitmap;
      });
      job.catch(() => this.inflight.delete(key));
      this.inflight.set(key, job);
    }
    return job;
  }

  dispose() {
    for (const bitmap of this.cache.values()) bitmap.close();
    this.cache.clear();
    this.bytes = 0;
    this.gpu?.dispose();
    this.worker?.terminate();
  }

  private store(key: string, bitmap: ImageBitmap) {
    this.cache.set(key, bitmap);
    this.bytes += bitmap.width * bitmap.height * 4;
    // Least recently used first; the newest entry always stays.
    while (this.bytes > this.maxBytes && this.cache.size > 1) {
      const [oldest, old] = this.cache.entries().next().value as [string, ImageBitmap];
      this.cache.delete(oldest);
      this.bytes -= old.width * old.height * 4;
      old.close();
    }
  }

  private async process(r: RenderRequest): Promise<ImageBitmap> {
    const scale = r.width / r.sourceWidth;
    const gpu = this.prefer === 'webgl' ? this.getGpu() : null;
    if (gpu && !gpu.lost) {
      try {
        return gpu.render(r.source, r.width, r.height, r.adjustments, scale);
      } catch {
        // Too large for the GPU or a shader problem: use the CPU path.
      }
    }
    return this.cpu(r, scale);
  }

  private getGpu(): WebGLAdjuster | null {
    if (this.gpu === undefined) this.gpu = WebGLAdjuster.create();
    return this.gpu;
  }

  private getWorker(): Worker | null {
    if (this.worker || this.workerFailed) return this.worker;
    if (typeof Worker === 'undefined') {
      this.workerFailed = true;
      return null;
    }
    try {
      this.worker = new Worker(new URL('./imaging.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.workerFailed = true;
      return null;
    }
    this.worker.onmessage = ({
      data,
    }: MessageEvent<{ id: number; result?: ImageBitmap; error?: string }>) => {
      this.waiting.get(data.id)?.(data);
      this.waiting.delete(data.id);
    };
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.workerFailed = true;
      this.worker?.terminate();
      this.worker = null;
      for (const done of this.waiting.values()) done({ error: 'worker-failed' });
      this.waiting.clear();
    };
    return this.worker;
  }

  private async cpu(r: RenderRequest, scale: number): Promise<ImageBitmap> {
    const worker = this.getWorker();
    if (worker) {
      const id = this.nextId++;
      const source = await createImageBitmap(r.source, { premultiplyAlpha: 'none' });
      const reply = await new Promise<{ result?: ImageBitmap; error?: string }>((resolve) => {
        this.waiting.set(id, resolve);
        worker.postMessage(
          { id, source, width: r.width, height: r.height, adjustments: r.adjustments, scale },
          [source],
        );
      });
      if (reply.result) return reply.result;
      if (reply.error !== 'worker-failed') throw new Error(reply.error);
    }
    return cpuRender(r.source, r.width, r.height, r.adjustments, scale);
  }
}

let shared: ImagingPipeline | null = null;

export function getImagingPipeline(): ImagingPipeline {
  shared ??= new ImagingPipeline();
  return shared;
}
