/** Writing and reading .cbpm files (see @core/files for the layout). */
import JSZip from 'jszip';
import type { ExportScope } from '@core/export';
import {
  CBPM_FORMAT,
  CBPM_FORMAT_VERSION,
  CBPM_MIME,
  CbpmManifestSchema,
  archivePath,
  storedFiles,
  subsetProject,
  type CbpmManifest,
} from '@core/files';
import {
  MigrationError,
  newId,
  orderedPageIds,
  loadProject,
  type Project,
  type ProjectId,
} from '@core/model';
import { APP_VERSION } from '@core/version';
import { buildZip, type ZipEntry } from '../export/zip';
import type { AssetService } from '../storage/assets';
import type { ProjectRepository } from '../storage/projects';

export type CbpmErrorCode = 'notCbpm' | 'newer' | 'damaged';

/** A file that cannot be opened, with a message to show the user. */
export class CbpmError extends Error {
  constructor(
    readonly code: CbpmErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CbpmError';
  }
}

export interface WriteCbpmOptions {
  /** A small preview of the first page, stored as thumbnails/cover.<ext>. */
  cover?: Blob | null;
  /** Fixed creation time (tests). */
  now?: Date;
}

export interface WrittenCbpm {
  blob: Blob;
  manifest: CbpmManifest;
  /** Hashes of stored files that could not be found (left out of the archive). */
  missing: string[];
}

/** Packs a project, or some of its chapters or pages, with the images and fonts they use. */
export async function writeCbpm(
  project: Project,
  scope: ExportScope,
  getBlob: (hash: string) => Promise<Blob | undefined>,
  options: WriteCbpmOptions = {},
): Promise<WrittenCbpm> {
  const cut = subsetProject(project, scope);
  const entries: ZipEntry[] = [];
  const files: CbpmManifest['files'] = [];
  const missing: string[] = [];
  for (const file of storedFiles(cut.project)) {
    const blob = await getBlob(file.hash);
    if (!blob) {
      missing.push(file.hash);
      continue;
    }
    const path = archivePath(file.kind, file.hash, file.mime);
    entries.push({ path, data: blob });
    files.push({ hash: file.hash, path, mime: file.mime, bytes: blob.size });
  }
  if (options.cover) {
    entries.push({
      path: `thumbnails/cover.${options.cover.type === 'image/png' ? 'png' : 'jpg'}`,
      data: options.cover,
    });
  }
  const manifest: CbpmManifest = {
    format: CBPM_FORMAT,
    formatVersion: CBPM_FORMAT_VERSION,
    appVersion: APP_VERSION,
    schemaVersion: cut.project.schemaVersion,
    scope: cut.scope,
    created: (options.now ?? new Date()).toISOString(),
    name: project.name,
    pageCount: orderedPageIds(cut.project).length,
    files,
  };
  entries.unshift(
    { path: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    { path: 'project.json', data: JSON.stringify(cut.project) },
  );
  const zip = await buildZip(entries);
  return { blob: new Blob([zip], { type: CBPM_MIME }), manifest, missing };
}

export interface CbpmContents {
  manifest: CbpmManifest;
  /** The document, migrated to the current schema and validated. */
  project: Project;
  /** Stored files by hash, typed with their MIME type. */
  files: Map<string, Blob>;
  /** Hashes listed in the manifest but absent from the archive. */
  missing: string[];
  cover: Blob | null;
}

/** Opens a .cbpm file. Throws a CbpmError that says what is wrong with a file that cannot be used. */
export async function readCbpm(blob: Blob): Promise<CbpmContents> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(blob);
  } catch {
    throw new CbpmError('notCbpm', 'This is not a .cbpm file.');
  }
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) throw new CbpmError('notCbpm', 'This is not a .cbpm file (it has no manifest).');
  const raw = parseJson(await manifestFile.async('string'));
  if (!raw || typeof raw !== 'object' || (raw as { format?: unknown }).format !== CBPM_FORMAT) {
    throw new CbpmError('notCbpm', 'This is not a .cbpm file.');
  }
  const version = (raw as { formatVersion?: unknown }).formatVersion;
  if (typeof version === 'number' && version > CBPM_FORMAT_VERSION) {
    throw new CbpmError(
      'newer',
      'This file was saved by a newer version of the app. Update the app to open it.',
    );
  }
  const parsed = CbpmManifestSchema.safeParse(raw);
  if (!parsed.success) throw new CbpmError('damaged', 'This file is damaged: its manifest cannot be read.');
  const manifest = parsed.data;

  const projectFile = zip.file('project.json');
  if (!projectFile) throw new CbpmError('damaged', 'This file is damaged: it has no project.');
  let project: Project;
  try {
    project = loadProject(parseJson(await projectFile.async('string')));
  } catch (err) {
    if (err instanceof MigrationError && /newer version/.test(err.message)) {
      throw new CbpmError(
        'newer',
        'This file was saved by a newer version of the app. Update the app to open it.',
      );
    }
    throw new CbpmError('damaged', 'This file is damaged: its project cannot be read.');
  }

  const files = new Map<string, Blob>();
  const missing: string[] = [];
  for (const f of manifest.files) {
    const entry = zip.file(f.path);
    if (!entry) {
      missing.push(f.hash);
      continue;
    }
    files.set(f.hash, new Blob([await entry.async('arraybuffer')], { type: f.mime }));
  }
  const coverFile = zip.file(/^thumbnails\/cover\.(png|jpg)$/)[0];
  const cover = coverFile
    ? new Blob([await coverFile.async('arraybuffer')], {
        type: coverFile.name.endsWith('png') ? 'image/png' : 'image/jpeg',
      })
    : null;
  return { manifest, project, files, missing, cover };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Puts a file's images and fonts into the asset store. Returns the project
 * with references fixed up if a stored copy turned out to have another hash.
 */
export async function storeCbpmFiles(contents: CbpmContents, assets: AssetService): Promise<Project> {
  const project = structuredClone(contents.project);
  const renamed = new Map<string, string>();
  const meta = new Map(Object.values(project.assets).map((a) => [a.hash, a]));
  for (const [hash, blob] of contents.files) {
    const ref = meta.get(hash);
    const info = await assets.put(
      blob,
      ref ? { width: ref.width, height: ref.height, hasAlpha: ref.hasAlpha } : { width: 1, height: 1 },
    );
    if (info.hash !== hash) renamed.set(hash, info.hash);
  }
  if (renamed.size) {
    for (const a of Object.values(project.assets)) a.hash = renamed.get(a.hash) ?? a.hash;
    for (const f of project.fonts) if (f.hash) f.hash = renamed.get(f.hash) ?? f.hash;
  }
  return project;
}

/**
 * Adds an opened file to the library as a project of its own (a new id if
 * the library already has its id, so nothing is overwritten).
 */
export async function openCbpmAsProject(
  contents: CbpmContents,
  repo: ProjectRepository,
  assets: AssetService,
): Promise<Project> {
  const project = await storeCbpmFiles(contents, assets);
  if (await repo.load(project.id)) project.id = newId('project') as ProjectId;
  project.updatedAt = new Date().toISOString();
  await repo.save(project);
  return project;
}

/** Whether a dropped or picked file looks like a .cbpm. */
export function isCbpmFile(file: { name: string; type?: string }): boolean {
  return /\.cbpm$/i.test(file.name) || file.type === CBPM_MIME;
}
