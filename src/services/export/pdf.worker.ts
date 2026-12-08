import { buildPdfNow, type PdfPageImage, type PdfSpec } from './pdfTask';

self.onmessage = async ({ data }: MessageEvent<{ id: number; spec: PdfSpec; images: PdfPageImage[] }>) => {
  try {
    const bytes = await buildPdfNow(data.spec, data.images);
    self.postMessage({ id: data.id, bytes }, { transfer: [bytes.buffer as ArrayBuffer] });
  } catch (err) {
    self.postMessage({ id: data.id, error: err instanceof Error ? err.message : String(err) });
  }
};
