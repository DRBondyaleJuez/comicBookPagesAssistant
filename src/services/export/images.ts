/**
 * Exports pages as image files: renders each page in turn and writes it into
 * the chosen folder, or collects everything into a ZIP download.
 */
import { pageImageFormat, safeFileName, type ExportFile } from '@core/export';
import type { ExportSettings, Project } from '@core/model';
import { writeFile, downloadBlob } from './folder';
import { ExportError, type PageRenderer } from './render';
import { buildZip, type ZipEntry } from './zip';

export type ExportTarget =
  | { kind: 'folder'; handle: FileSystemDirectoryHandle }
  | { kind: 'zip'; /** Archive name without extension. */ name: string };

export interface ExportProgress {
  /** Files finished. */
  done: number;
  total: number;
  /** The file being rendered, or null when packing the ZIP. */
  current: ExportFile | null;
  /** 0–1, counting partial progress of the current page. */
  fraction: number;
}

export interface ExportResult {
  files: number;
  /** Pages in a PDF or CBZ. */
  pages?: number;
  bytes: number;
  /** Folder name, or the ZIP file name. */
  destination: string;
  failed: { file: ExportFile; message: string }[];
}

export interface ExportRun {
  renderer: PageRenderer;
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
  /** Encodes a zip (swappable in tests). */
  zip?: (entries: ZipEntry[]) => Promise<Blob>;
  /** Saves the zip (swappable in tests). */
  download?: (blob: Blob, name: string) => void;
  /** Writes a file into the folder (swappable in tests). */
  write?: (root: FileSystemDirectoryHandle, path: string, blob: Blob) => Promise<void>;
}

export async function exportImages(
  project: Project,
  files: readonly ExportFile[],
  settings: ExportSettings,
  target: ExportTarget,
  run: ExportRun,
): Promise<ExportResult> {
  const { renderer, signal, onProgress } = run;
  const write = run.write ?? writeFile;
  const entries: ZipEntry[] = [];
  const failed: ExportResult['failed'] = [];
  let bytes = 0;
  let done = 0;
  const report = (current: ExportFile | null, part = 0) =>
    onProgress?.({
      done,
      total: files.length,
      current,
      fraction: files.length ? (done + part) / files.length : 1,
    });

  for (const file of files) {
    if (signal?.aborted) throw new ExportError('aborted', 'Export cancelled');
    report(file);
    try {
      const blob = await renderer.renderPage(project, file.pageId, {
        dpi: settings.dpi,
        includeBleed: settings.includeBleed,
        transparent: settings.transparent,
        format: pageImageFormat(settings),
        quality: settings.quality,
        signal,
        onProgress: (part) => report(file, part),
      });
      if (target.kind === 'folder') await write(target.handle, file.path, blob);
      else entries.push({ path: file.path, data: blob });
      bytes += blob.size;
    } catch (err) {
      if (err instanceof ExportError && err.code === 'aborted') throw err;
      failed.push({ file, message: err instanceof Error ? err.message : String(err) });
    }
    done++;
  }

  if (target.kind === 'folder') {
    report(null);
    return { files: done - failed.length, bytes, destination: target.handle.name, failed };
  }
  report(null);
  if (signal?.aborted) throw new ExportError('aborted', 'Export cancelled');
  const name = `${safeFileName(target.name, 'comic')}.zip`;
  const zip = await (run.zip ?? buildZip)(entries);
  (run.download ?? downloadBlob)(zip, name);
  return { files: entries.length, bytes: zip.size, destination: name, failed };
}
