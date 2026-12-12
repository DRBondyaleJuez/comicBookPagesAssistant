import { buildZipNow, type ZipEntry } from './zipTask';

self.onmessage = async ({ data }: MessageEvent<{ id: number; entries: ZipEntry[] }>) => {
  try {
    const blob = await buildZipNow(data.entries);
    self.postMessage({ id: data.id, blob });
  } catch (err) {
    self.postMessage({ id: data.id, error: err instanceof Error ? err.message : String(err) });
  }
};
