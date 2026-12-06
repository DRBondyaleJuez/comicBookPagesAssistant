import { runImageTask, type AnalyzedImage, type ImageTask, type ImageTaskResult } from './processing';

interface Pending {
  resolve: (value: AnalyzedImage | Blob) => void;
  reject: (error: Error) => void;
}

/**
 * Runs image work (thumbnails, transparency scans, downscaling) in a Worker
 * so big images never freeze the editor. Falls back to the main thread when
 * the Worker cannot start.
 */
export class ImageProcessor {
  private worker: Worker | null = null;
  private failed = false;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  private getWorker(): Worker | null {
    if (this.worker || this.failed) return this.worker;
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      this.failed = true;
      return null;
    }
    try {
      this.worker = new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.failed = true;
      return null;
    }
    this.worker.onmessage = ({
      data,
    }: MessageEvent<{ id: number; result?: AnalyzedImage | Blob; error?: string }>) => {
      const job = this.pending.get(data.id);
      if (!job) return;
      this.pending.delete(data.id);
      if (data.error !== undefined) job.reject(new Error(data.error));
      else job.resolve(data.result!);
    };
    this.worker.onerror = (e) => {
      // The worker could not load: finish everything waiting on the main thread from now on.
      e.preventDefault();
      this.failed = true;
      this.worker?.terminate();
      this.worker = null;
      for (const job of this.pending.values()) job.reject(new Error('worker-failed'));
      this.pending.clear();
    };
    return this.worker;
  }

  run<T extends ImageTask>(task: T): Promise<ImageTaskResult<T>> {
    const worker = this.getWorker();
    if (!worker) return runImageTask(task) as Promise<ImageTaskResult<T>>;
    const id = this.nextId++;
    const done = new Promise<AnalyzedImage | Blob>((resolve, reject) =>
      this.pending.set(id, { resolve, reject }),
    );
    worker.postMessage({ id, task });
    return done.catch((error: Error) => {
      if (error.message === 'worker-failed') return runImageTask(task);
      throw error;
    }) as Promise<ImageTaskResult<T>>;
  }

  analyze(blob: Blob) {
    return this.run({ kind: 'analyze', blob });
  }

  resize(blob: Blob, width: number, height: number) {
    return this.run({ kind: 'resize', blob, width, height });
  }
}

let shared: ImageProcessor | null = null;

export function getImageProcessor(): ImageProcessor {
  shared ??= new ImageProcessor();
  return shared;
}
