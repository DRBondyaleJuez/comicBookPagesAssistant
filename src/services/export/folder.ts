/**
 * Export folders (File System Access API, Chromium): the user picks a folder
 * once per project; its handle is kept in IndexedDB and permission is asked
 * again when the browser has forgotten it. Other browsers download a ZIP.
 */
import { DEFAULT_EXPORT_SETTINGS } from '@core/export';
import { ExportSettingsSchema, type ExportSettings } from '@core/model';
import { getDatabase, type CbpmDatabase } from '../storage/db';

type Permission = 'granted' | 'denied' | 'prompt';
interface PermissionHandle {
  queryPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
}
type DirectoryPicker = (options?: {
  id?: string;
  mode?: 'read' | 'readwrite';
  startIn?: FileSystemHandle | 'pictures' | 'documents' | 'downloads' | 'desktop';
}) => Promise<FileSystemDirectoryHandle>;

const key = (projectId: string) => `exportFolder:${projectId}`;
const prefsKey = (projectId: string) => `exportPrefs:${projectId}`;

/** What the export dialog remembers per project (not part of the document or its undo history). */
export interface ExportPrefs {
  settings: ExportSettings;
  scope: 'page' | 'selected' | 'chapters' | 'project';
  destination: 'folder' | 'zip';
}

export class ExportFolders {
  constructor(private readonly db: CbpmDatabase = getDatabase()) {}

  /** Whether this browser can write into a folder the user picks. */
  supported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
    );
  }

  /** The folder picked last time for this project, if any. */
  async remembered(projectId: string): Promise<FileSystemDirectoryHandle | null> {
    const row = await this.db.settings.get(key(projectId));
    const handle = row?.value as FileSystemDirectoryHandle | undefined;
    return handle && handle.kind === 'directory' ? handle : null;
  }

  /** Asks the user for a folder (starting at the last one) and remembers it; null if cancelled. */
  async choose(projectId: string): Promise<FileSystemDirectoryHandle | null> {
    const picker = (window as unknown as { showDirectoryPicker: DirectoryPicker }).showDirectoryPicker;
    const last = await this.remembered(projectId);
    try {
      const handle = await picker({ id: 'cbpm-export', mode: 'readwrite', startIn: last ?? 'pictures' });
      await this.db.settings.put({ key: key(projectId), value: handle });
      return handle;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return null;
      throw err;
    }
  }

  /** The export dialog's last choices for this project, if still valid. */
  async prefs(projectId: string): Promise<ExportPrefs | null> {
    const value = (await this.db.settings.get(prefsKey(projectId)))?.value as
      Partial<ExportPrefs> | undefined;
    // Settings saved by an older version lack newer fields: fill them with defaults.
    const settings = ExportSettingsSchema.safeParse({ ...DEFAULT_EXPORT_SETTINGS, ...value?.settings });
    if (!value || !settings.success) return null;
    return {
      settings: settings.data,
      scope: value.scope ?? 'project',
      destination: value.destination === 'zip' ? 'zip' : 'folder',
    };
  }

  async savePrefs(projectId: string, prefs: ExportPrefs): Promise<void> {
    await this.db.settings.put({ key: prefsKey(projectId), value: prefs });
  }

  async forget(projectId: string): Promise<void> {
    await this.db.settings.delete(key(projectId));
  }

  /**
   * Makes sure the folder can be written, asking the user if the browser
   * needs to (call it from a click). False if the user said no.
   */
  async ensureAccess(handle: FileSystemDirectoryHandle): Promise<boolean> {
    const h = handle as unknown as PermissionHandle;
    if (!h.queryPermission) return true;
    if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
    return (await h.requestPermission?.({ mode: 'readwrite' })) === 'granted';
  }
}

/** Writes a file at `path` (folders separated by "/") inside `root`, creating folders as needed. */
export async function writeFile(root: FileSystemDirectoryHandle, path: string, blob: Blob): Promise<void> {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop();
  if (!name) throw new Error(`Invalid file path: ${path}`);
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  const file = await dir.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  try {
    await writable.write(blob);
  } finally {
    await writable.close();
  }
}

/** Starts a browser download of a blob. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

let shared: ExportFolders | null = null;
export function getExportFolders(): ExportFolders {
  shared ??= new ExportFolders();
  return shared;
}
