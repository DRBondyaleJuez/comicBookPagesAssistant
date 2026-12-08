import { buildPdfNow, type PdfPageImage, type PdfSpec } from './pdfTask';

export type { PdfPageImage, PdfSpec };

let nextId = 1;

/** Builds the PDF in a Worker (embedding big PNGs is slow), or here if a Worker cannot start. */
export async function buildPdf(spec: PdfSpec, images: PdfPageImage[]): Promise<Blob> {
  const toBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'application/pdf' });
  if (typeof Worker === 'undefined') return toBlob(await buildPdfNow(spec, images));
  let worker: Worker;
  try {
    worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return toBlob(await buildPdfNow(spec, images));
  }
  const id = nextId++;
  try {
    const bytes = await new Promise<Uint8Array>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<{ id: number; bytes?: Uint8Array; error?: string }>) => {
        if (data.id !== id) return;
        if (data.bytes) resolve(data.bytes);
        else reject(new Error(data.error ?? 'Could not build the PDF'));
      };
      worker.onerror = (e) => {
        e.preventDefault();
        buildPdfNow(spec, images).then(resolve, reject);
      };
      worker.postMessage({ id, spec, images });
    });
    return toBlob(bytes);
  } finally {
    worker.terminate();
  }
}
