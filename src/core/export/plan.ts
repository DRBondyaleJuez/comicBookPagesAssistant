/** Which pages an export covers and the file each page becomes. */
import { orderedPageIds, type ChapterId, type ExportSettings, type PageId, type Project } from '../model';
import { dateStamp, expandName, safeFileName, uniqueName, type NamePadding } from './naming';
import { FORMAT_EXTENSION } from './settings';

export type ExportScope =
  { kind: 'pages'; pageIds: PageId[] } | { kind: 'chapters'; chapterIds: ChapterId[] } | { kind: 'project' };

export interface ExportFile {
  pageId: PageId;
  /** Folder inside the destination, or '' for the top. */
  folder: string;
  name: string;
  /** folder/name */
  path: string;
}

/** The scope's pages in reading order (unknown ids are skipped). */
export function scopePageIds(project: Project, scope: ExportScope): PageId[] {
  const all = orderedPageIds(project);
  if (scope.kind === 'project') return all;
  if (scope.kind === 'pages') {
    const wanted = new Set(scope.pageIds);
    return all.filter((id) => wanted.has(id));
  }
  const chapters = new Set(scope.chapterIds);
  return project.chapters.filter((c) => chapters.has(c.id)).flatMap((c) => c.pageIds as PageId[]);
}

const digits = (n: number) => String(Math.max(1, n)).length;

/** The files an export writes, in reading order, with unique names in each folder. */
export function exportFiles(
  project: Project,
  scope: ExportScope,
  settings: Pick<ExportSettings, 'format' | 'nameTemplate' | 'zeroPad' | 'chapterFolders'>,
  date: Date = new Date(),
): ExportFile[] {
  const pageIds = new Set(scopePageIds(project, scope));
  const pageNo = new Map(orderedPageIds(project).map((id, i) => [id, i + 1]));
  const longest = Math.max(1, ...project.chapters.map((c) => c.pageIds.length));
  const pad: NamePadding = settings.zeroPad
    ? {
        chapterNo: Math.max(2, digits(project.chapters.length)),
        page: Math.max(2, digits(longest)),
        pageNo: Math.max(3, digits(pageNo.size)),
      }
    : { chapterNo: 0, page: 0, pageNo: 0 };
  const extension = FORMAT_EXTENSION[settings.format];
  const stamp = dateStamp(date);
  const taken = new Map<string, Set<string>>();
  const folders = new Set<string>();
  const files: ExportFile[] = [];

  project.chapters.forEach((chapter, ci) => {
    const chapterNo = ci + 1;
    const chapterTitle = chapter.title.trim() || `Chapter ${chapterNo}`;
    let folder = '';
    if (settings.chapterFolders && chapter.pageIds.some((id) => pageIds.has(id as PageId))) {
      const base = safeFileName(
        `${String(chapterNo).padStart(pad.chapterNo || 2, '0')} ${chapterTitle}`,
        'chapter',
      );
      folder = base;
      for (let n = 2; folders.has(folder.toLowerCase()); n++) folder = `${base} (${n})`;
      folders.add(folder.toLowerCase());
    }
    chapter.pageIds.forEach((id, pi) => {
      if (!pageIds.has(id as PageId)) return;
      const page = project.pages[id];
      if (!page) return;
      const no = pageNo.get(id as PageId)!;
      const raw = expandName(
        settings.nameTemplate,
        {
          project: project.name,
          chapter: chapterTitle,
          chapterNo,
          page: pi + 1,
          pageNo: no,
          title: page.title.trim(),
          date: stamp,
        },
        pad,
      );
      const base = safeFileName(raw, `page-${String(no).padStart(pad.pageNo, '0')}`);
      const inFolder = taken.get(folder) ?? new Set<string>();
      taken.set(folder, inFolder);
      const name = uniqueName(base, extension, inFolder);
      files.push({ pageId: id as PageId, folder, name, path: folder ? `${folder}/${name}` : name });
    });
  });
  return files;
}
