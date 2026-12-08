import { buildZipNow, type ZipEntry } from './zipTask';

export type { ZipEntry };

let nextId = 1;

/** Builds a ZIP in a Worker, or on the main thread if a Worker cannot start. */
export async function buildZip(entries: readonly ZipEntry[]): Promise<Blob> {
  if (typeof Worker === 'undefined') return buildZipNow(entries);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./zip.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return buildZipNow(entries);
  }
  const id = nextId++;
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<{ id: number; blob?: Blob; error?: string }>) => {
        if (data.id !== id) return;
        if (data.blob) resolve(data.blob);
        else reject(new Error(data.error ?? 'Could not build the ZIP'));
      };
      worker.onerror = (e) => {
        e.preventDefault();
        buildZipNow(entries).then(resolve, reject);
      };
      worker.postMessage({ id, entries });
    });
  } finally {
    worker.terminate();
  }
}
