/**
 * PDF and CBZ export: every page is rendered, then the pages become one print
 * PDF (real page size, trim and bleed boxes, optional crop marks and spreads,
 * chapter bookmarks) or one CBZ archive with ComicInfo.xml.
 */
import { comicInfoXml, dateStamp, pdfLayout, renderArea, type DocumentPage } from '@core/export';
import type { ExportSettings, Project } from '@core/model';
import { downloadBlob, writeFile } from './folder';
import type { ExportProgress, ExportResult, ExportRun, ExportTarget } from './images';
import { buildPdf, type PdfPageImage } from './pdf';
import { ExportError } from './render';
import { buildZip } from './zip';

export interface DocumentRun extends ExportRun {
  /** Builds the PDF (swappable in tests). */
  pdf?: typeof buildPdf;
  /** Fixed time for the file's metadata. */
  now?: Date;
}

export async function exportDocument(
  project: Project,
  pages: readonly DocumentPage[],
  fileName: string,
  settings: ExportSettings,
  target: ExportTarget,
  run: DocumentRun,
): Promise<ExportResult> {
  if (settings.format !== 'pdf' && settings.format !== 'cbz') {
    throw new ExportError('encode', 'Not a document format');
  }
  const { renderer, signal, onProgress } = run;
  const total = pages.length;
  const blobs: Blob[] = [];
  const report = (done: number, part = 0) =>
    onProgress?.({
      done,
      total,
      current:
        done < total ? { pageId: pages[done]!.pageId, folder: '', name: fileName, path: fileName } : null,
      // Rendering is most of the work; packing gets the last 10 %.
      fraction: total ? ((done + part) / total) * 0.9 : 0.9,
    } satisfies ExportProgress);

  for (const [i, page] of pages.entries()) {
    if (signal?.aborted) throw new ExportError('aborted', 'Export cancelled');
    report(i);
    blobs.push(
      await renderer.renderPage(project, page.pageId, {
        dpi: settings.dpi,
        includeBleed: settings.includeBleed,
        transparent: settings.format === 'cbz' && settings.transparent,
        format: settings.pageImage,
        quality: settings.quality,
        signal,
        onProgress: (part) => report(i, part),
      }),
    );
  }
  report(total);
  if (signal?.aborted) throw new ExportError('aborted', 'Export cancelled');

  const now = run.now ?? new Date();
  let file: Blob;
  if (settings.format === 'pdf') {
    const layout = pdfLayout({
      settings: project.settings,
      includeBleed: settings.includeBleed,
      cropMarks: settings.cropMarks,
      spreads: settings.spreads,
      direction: project.settings.readingDirection,
      pageCount: total,
      chapters: pages.flatMap((p, i) => (p.chapterStart ? [{ title: p.chapterStart, firstPage: i }] : [])),
    });
    const images: PdfPageImage[] = await Promise.all(
      blobs.map(async (b) => ({ data: await b.arrayBuffer(), type: settings.pageImage })),
    );
    file = await (run.pdf ?? buildPdf)(
      { layout, title: project.name, author: settings.author, date: now.toISOString() },
      images,
    );
  } else {
    const size = renderArea(project.settings, settings.dpi, settings.includeBleed);
    const xml = comicInfoXml({
      title: project.name,
      series: project.name,
      writer: settings.author,
      direction: project.settings.readingDirection,
      date: dateStamp(now),
      pages: pages.map((p) => ({
        width: size.width,
        height: size.height,
        bookmark: p.chapterStart ?? undefined,
      })),
    });
    const zip = await (run.zip ?? buildZip)([
      { path: 'ComicInfo.xml', data: xml },
      ...pages.map((p, i) => ({ path: p.path, data: blobs[i]! })),
    ]);
    file = new Blob([zip], { type: 'application/vnd.comicbook+zip' });
  }

  if (target.kind === 'folder') {
    await (run.write ?? writeFile)(target.handle, fileName, file);
    return {
      files: 1,
      pages: total,
      bytes: file.size,
      destination: `${target.handle.name}/${fileName}`,
      failed: [],
    };
  }
  (run.download ?? downloadBlob)(file, fileName);
  return { files: 1, pages: total, bytes: file.size, destination: fileName, failed: [] };
}
