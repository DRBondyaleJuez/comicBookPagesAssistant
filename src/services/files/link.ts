/**
 * "Link to a folder" (Chromium): after autosave, the project is also written
 * as <name>.cbpm into a folder the user picked, so there is a real file on
 * disk. The browser may forget the permission between visits; writing then
 * pauses until the user clicks to allow it again.
 */
import { safeFileName } from '@core/export';
import { CBPM_EXTENSION } from '@core/files';
import type { Project } from '@core/model';
import { writeFile } from '../export/folder';
import { getDatabase, type CbpmDatabase } from '../storage/db';
import { writeCbpm } from './cbpm';

type Permission = 'granted' | 'denied' | 'prompt';
interface PermissionHandle {
  queryPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<Permission>;
}
type DirectoryPicker = (options?: { id?: string; mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;

export type LinkState = 'off' | 'idle' | 'writing' | 'paused' | 'error';

export interface LinkStatus {
  state: LinkState;
  /** Name of the linked folder. */
  folder: string | null;
  /** Name of the file written into it. */
  file: string | null;
  savedAt: string | null;
  error: string | null;
}

export interface FolderLinkOptions {
  db?: CbpmDatabase;
  /** Wait this long after a save before writing (writing copies every image). */
  debounceMs?: number;
  onChange?: (status: LinkStatus) => void;
}

const key = (projectId: string) => `linkedFolder:${projectId}`;

export function folderLinkSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export class FolderLink {
  private handle: FileSystemDirectoryHandle | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private again = false;
  private readonly db: CbpmDatabase;
  private readonly debounceMs: number;
  status: LinkStatus = { state: 'off', folder: null, file: null, savedAt: null, error: null };

  constructor(
    private readonly projectId: string,
    private readonly getProject: () => Project,
    private readonly getBlob: (hash: string) => Promise<Blob | undefined>,
    private readonly options: FolderLinkOptions = {},
  ) {
    this.db = options.db ?? getDatabase();
    this.debounceMs = options.debounceMs ?? 3000;
  }

  /** Restores the link saved for this project; paused if the browser needs to ask again. */
  async init(): Promise<void> {
    const value = (await this.db.settings.get(key(this.projectId)))?.value as
      FileSystemDirectoryHandle | undefined;
    if (!value || value.kind !== 'directory') return;
    this.handle = value;
    const granted = (await permission(value, false)) === 'granted';
    this.set({ state: granted ? 'idle' : 'paused', folder: value.name, file: this.fileName() });
  }

  /** Asks for a folder, links it and writes the file now. False if cancelled. */
  async link(): Promise<boolean> {
    const picker = (window as unknown as { showDirectoryPicker: DirectoryPicker }).showDirectoryPicker;
    let handle: FileSystemDirectoryHandle;
    try {
      handle = await picker({ id: 'cbpm-link', mode: 'readwrite' });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
      throw err;
    }
    this.handle = handle;
    await this.db.settings.put({ key: key(this.projectId), value: handle });
    this.set({ state: 'idle', folder: handle.name, file: this.fileName(), error: null });
    await this.writeNow();
    return true;
  }

  async unlink(): Promise<void> {
    clearTimeout(this.timer);
    this.handle = null;
    await this.db.settings.delete(key(this.projectId));
    this.set({ state: 'off', folder: null, file: null, savedAt: null, error: null });
  }

  /** Asks the browser for permission again (call from a click) and writes. */
  async resume(): Promise<boolean> {
    if (!this.handle) return false;
    if ((await permission(this.handle, true)) !== 'granted') return false;
    this.set({ state: 'idle', error: null });
    await this.writeNow();
    return true;
  }

  /** Call after each autosave. */
  schedule(): void {
    if (!this.handle || this.status.state === 'paused') return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.writeNow(), this.debounceMs);
  }

  /** Writes the file now (after any write in progress). */
  async writeNow(): Promise<void> {
    clearTimeout(this.timer);
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.write().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.writeNow();
      }
    });
    return this.running;
  }

  stop(): void {
    clearTimeout(this.timer);
  }

  private async write(): Promise<void> {
    const handle = this.handle;
    if (!handle) return;
    if ((await permission(handle, false)) !== 'granted') {
      this.set({ state: 'paused' });
      return;
    }
    this.set({ state: 'writing' });
    try {
      const { blob } = await writeCbpm(this.getProject(), { kind: 'project' }, this.getBlob);
      const file = this.fileName();
      await writeFile(handle, file, blob);
      this.set({ state: 'idle', file, savedAt: new Date().toISOString(), error: null });
    } catch (err) {
      this.set({ state: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  }

  private fileName(): string {
    return `${safeFileName(this.getProject().name, 'project')}.${CBPM_EXTENSION}`;
  }

  private set(patch: Partial<LinkStatus>) {
    this.status = { ...this.status, ...patch };
    this.options.onChange?.(this.status);
  }
}

async function permission(handle: FileSystemDirectoryHandle, ask: boolean): Promise<Permission> {
  const h = handle as unknown as PermissionHandle;
  if (!h.queryPermission) return 'granted';
  const now = await h.queryPermission({ mode: 'readwrite' });
  if (now === 'granted' || !ask) return now;
  return (await h.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
}
