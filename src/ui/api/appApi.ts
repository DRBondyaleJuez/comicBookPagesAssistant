/**
 * The automation API in the running app: `window.cbpm` and everything that
 * drives the app from outside go through here. It finds the open project by
 * itself, so one API works on the home screen and in the editor.
 */
import { ApiError, createApi, type Api, type ApiHost, type ExportedFile } from '@core/api';
import type { CommandSource, DocumentStore } from '@core/commands';
import {
  canvasFits,
  documentFileName,
  documentPages,
  exportFiles,
  isDocumentFormat,
  maxDpi,
  renderArea,
  safeFileName,
} from '@core/export';
import { defaultSettings } from '@core/model';
import { loadFonts, styleFonts } from '@canvas/text';
import {
  PageRenderer,
  buildZip,
  downloadBlob,
  exportDocument,
  exportImages,
  type ExportRun,
} from '@services/export';
import type { ProjectRepository } from '@services/storage';
import { router } from '../router.svelte';
import { getAssetManager } from '../stores/assets.svelte';
import type { EditorState } from '../stores/editor.svelte';

/** The open editor, as the API needs it. */
export interface OpenEditor {
  store: DocumentStore;
  editor: EditorState;
}

let open: OpenEditor | null = null;
const waiting = new Set<() => void>();

/** Called by the editor while it is on screen. Returns what to run when it closes. */
export function attachEditor(editor: OpenEditor): () => void {
  open = editor;
  for (const done of [...waiting]) done();
  return () => {
    if (open === editor) open = null;
  };
}

export const openEditor = (): OpenEditor | null => open;

/** Longest wait for a project to open; a recovery question can hold it up. */
const OPEN_TIMEOUT_MS = 15_000;

async function openProject(id: string): Promise<void> {
  const ready = () => open?.store.project.id === id;
  if (ready()) return;
  await new Promise<void>((resolve, reject) => {
    const finish = (done: () => void) => {
      clearTimeout(timer);
      waiting.delete(check);
      done();
    };
    const check = () => ready() && finish(resolve);
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(
            new ApiError(
              'open-failed',
              'The project did not open',
              'Look at the app: it may be asking something.',
            ),
          ),
        ),
      OPEN_TIMEOUT_MS,
    );
    waiting.add(check);
    router.go({ name: 'project', id });
  });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(blob);
  });
}

/** The file name in a web address, for naming the image. */
function nameFromUrl(source: string): string {
  if (source.startsWith('data:')) return 'image';
  try {
    return decodeURIComponent(new URL(source, location.href).pathname.split('/').pop() || 'image');
  } catch {
    return 'image';
  }
}

async function fetchImage(source: string, name?: string): Promise<File> {
  if (!/^(data:|blob:|https?:)/i.test(source)) {
    throw new ApiError(
      'bad-image',
      'The app reads images from data: URLs and web addresses, not file paths',
      'Files on this computer can be added through the MCP server or the CLI.',
    );
  }
  const res = await fetch(source);
  if (!res.ok) throw new Error(`the address answered ${res.status}`);
  const blob = await res.blob();
  return new File([blob], name ?? nameFromUrl(source), { type: blob.type });
}

const withRenderer = async <T>(run: (renderer: PageRenderer) => Promise<T>): Promise<T> => {
  const renderer = new PageRenderer({ resolveUrl: (hash) => getAssetManager().imageUrl(hash) });
  try {
    return await run(renderer);
  } finally {
    renderer.dispose();
  }
};

function requireOpen(): OpenEditor {
  if (open) return open;
  throw new ApiError(
    'no-project',
    'No project is open',
    'Use listProjects and openProject, or createProject.',
  );
}

/** Refuses sizes the browser cannot draw, naming the highest that works. */
function checkSize(dpi: number, includeBleed: boolean) {
  const { settings } = requireOpen().store.project;
  const area = renderArea(settings, dpi, includeBleed);
  if (canvasFits(area.width, area.height)) return area;
  const max = maxDpi(settings, includeBleed);
  throw new ApiError('too-large', `${dpi} DPI is more than the browser can draw`, `Use ${max} DPI or less.`);
}

async function storeImage(from: string, name?: string) {
  const file = await fetchImage(from, name);
  const settings = open?.store.project.settings ?? defaultSettings();
  return getAssetManager().store(file, settings);
}

function appHost(repo: ProjectRepository, source: CommandSource): ApiHost {
  return {
    source,
    store: () => open?.store ?? null,
    fontsReady: async () => {
      if (open) await loadFonts(styleFonts(open.store.project));
    },
    selection: () => {
      const { editor } = requireOpen();
      return {
        pageId: editor.currentPageId,
        panelIds: [...editor.selectedPanelIds],
        dividerIds: [...editor.selectedEdgeIds],
        elementIds: [...editor.selectedElementIds],
      };
    },
    // The assistant uses the images already in the comic; it can't make the app fetch addresses.
    ...(source === 'assistant' ? {} : { storeImage }),
    listProjects: async () =>
      (await repo.list()).map((p) => ({
        id: p.id,
        name: p.name,
        pages: p.pageCount,
        chapters: p.chapterCount,
        updatedAt: p.updatedAt,
      })),
    addProject: async (project, openIt) => {
      await repo.save(project);
      if (openIt) await openProject(project.id);
    },
    openProject: async (id) => {
      if (!(await repo.list()).some((p) => p.id === id)) {
        throw new ApiError('not-found', `Project ${id} does not exist`, 'listProjects shows them all.');
      }
      await openProject(id);
    },
    renderPage: async (pageId, options) => {
      const { store } = requireOpen();
      const { width, height } = checkSize(options.dpi, options.includeBleed);
      const blob = await withRenderer((r) => r.renderPage(store.project, pageId, options));
      return { dataUrl: await blobToDataUrl(blob), mime: blob.type, width, height };
    },
    exportPages: async (scope, settings, destination) => {
      const { project } = requireOpen().store;
      checkSize(settings.dpi, settings.includeBleed);
      const files: { path: string; blob: Blob }[] = [];
      // Everything is collected first, then handed over as data or as one download.
      const target = { kind: 'folder', handle: { name: '' } as FileSystemDirectoryHandle } as const;
      await withRenderer(async (renderer) => {
        const run: ExportRun = {
          renderer,
          write: (_root, path, blob) => {
            files.push({ path, blob });
            return Promise.resolve();
          },
        };
        if (isDocumentFormat(settings.format)) {
          const pages = documentPages(project, scope, settings);
          if (!pages.length) throw new ApiError('empty', 'There are no pages to export');
          await exportDocument(
            project,
            pages,
            documentFileName(project, scope, settings),
            settings,
            target,
            run,
          );
          return;
        }
        const list = exportFiles(project, scope, settings);
        if (!list.length) throw new ApiError('empty', 'There are no pages to export');
        const { failed } = await exportImages(project, list, settings, target, run);
        if (failed.length) {
          throw new ApiError('export-failed', `${failed[0]!.file.path}: ${failed[0]!.message}`);
        }
      });
      if (destination === 'download') {
        const [only] = files;
        if (files.length === 1 && only) downloadBlob(only.blob, only.path.split('/').pop()!);
        else {
          const zip = await buildZip(files.map((f) => ({ path: f.path, data: f.blob })));
          downloadBlob(zip, `${safeFileName(project.name, 'comic')}.zip`);
        }
      }
      return Promise.all(
        files.map(async ({ path, blob }): Promise<ExportedFile> => ({
          path,
          mime: blob.type,
          bytes: blob.size,
          ...(destination === 'data' ? { dataUrl: await blobToDataUrl(blob) } : {}),
        })),
      );
    },
  };
}

/** An API on the running app whose changes are recorded under `source`. */
export const createAppApi = (repo: ProjectRepository, source: CommandSource): Api =>
  createApi(appHost(repo, source));

/** The API scripts and the console use, also on `window.cbpm`. */
let shared: Api | null = null;
/** The same API for the interface's own use: its changes are the person's. */
let own: Api | null = null;

export function installAppApi(repo: ProjectRepository): Api {
  shared = createAppApi(repo, 'api');
  own = createAppApi(repo, 'ui');
  (window as unknown as { cbpm?: Api }).cbpm = shared;
  return shared;
}

export function getAppApi(): Api {
  if (!shared) throw new Error('installAppApi() has not run');
  return shared;
}

export function getUiApi(): Api {
  if (!own) throw new Error('installAppApi() has not run');
  return own;
}
