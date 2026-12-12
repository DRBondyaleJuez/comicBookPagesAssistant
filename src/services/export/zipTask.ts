import JSZip from 'jszip';

export interface ZipEntry {
  /** Path inside the archive, folders separated by "/". */
  path: string;
  data: Blob | string;
}

/**
 * Builds a ZIP. Images are already compressed, so they are stored as they
 * are (fast, and the archive is barely bigger); text entries are deflated.
 */
export async function buildZipNow(entries: readonly ZipEntry[]): Promise<Blob> {
  const zip = new JSZip();
  for (const e of entries) {
    zip.file(e.path, e.data, {
      binary: typeof e.data !== 'string',
      compression: typeof e.data === 'string' ? 'DEFLATE' : 'STORE',
      // Fixed dates keep archives of the same pages identical.
      date: new Date(Date.UTC(2020, 0, 1)),
    });
  }
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
