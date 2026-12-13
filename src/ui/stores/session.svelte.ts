import { getContext, setContext } from 'svelte';
import { DocumentStore } from '@core/commands';
import type { Project } from '@core/model';
import { FolderLink, type LinkStatus } from '@services/files';
import {
  AssetService,
  Autosaver,
  getDatabase,
  holdFiles,
  isQuotaError,
  type SaveState,
  type SaveTarget,
} from '@services/storage';
import { tr } from '@ui/i18n';
import { announce } from '../a11y/announce.svelte';
import { storageFull } from './storageFull.svelte';
import { VersionState } from './versions.svelte';

/** One open project: its document store plus autosave, alive while the editor is open. */
export class ProjectSession {
  saveState = $state<SaveState>('saved');
  saveError = $state<string | null>(null);
  readonly store: DocumentStore;
  /** Saved and automatic versions of the project. */
  readonly versions: VersionState;
  /** "Link to a folder": autosave also writes <name>.cbpm there. */
  readonly link: FolderLink;
  linkStatus = $state<LinkStatus>({ state: 'off', folder: null, file: null, savedAt: null, error: null });
  private readonly autosaver: Autosaver;
  /** Undo can bring removed images back, so no file is cleaned up while a comic is open. */
  private readonly releaseFiles = holdFiles();
  private readonly onHide = () => {
    if (document.visibilityState === 'hidden') void this.autosaver.flush();
  };
  /**
   * Leaving normally (closing or reloading the tab) may not finish the last
   * save; the mark says so, so the unsaved copy is taken back without asking.
   * A crash leaves no mark, so the editor asks.
   */
  private readonly onPageHide = () => {
    markCleanExit(this.store.project.id);
    void this.autosaver.flush();
  };
  /** The browser asks before leaving while the latest changes exist only in this tab. */
  private readonly onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (this.saveState === 'error') e.preventDefault();
  };
  private readonly onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) takeCleanExit(this.store.project.id);
  };

  private announcedAt = 0;
  /** Screen readers hear failures at once and "Saved" at most twice a minute (autosave runs often). */
  private announceSave(state: SaveState) {
    if (state === 'error') announce(tr('Could not save'));
    else if (state === 'saved' && Date.now() - this.announcedAt > 30_000) {
      this.announcedAt = Date.now();
      announce(tr('Saved'));
    }
  }

  constructor(project: Project, target: SaveTarget) {
    this.store = new DocumentStore(project);
    this.autosaver = new Autosaver(this.store, target, {
      onState: (state, error) => {
        if (state !== this.saveState) this.announceSave(state);
        // A save that works again shows that there is room.
        if (state === 'saved' && this.saveError) storageFull.full = false;
        this.saveState = state;
        if (isQuotaError(error)) this.saveError = 'There is no room left in this browser';
        else if (error) this.saveError = error instanceof Error ? error.message : String(error);
        else if (state === 'saved') this.saveError = null;
        if (state === 'saved') this.link.schedule();
      },
    });
    this.autosaver.start();
    this.versions = new VersionState(this.store);
    const assets = new AssetService(getDatabase());
    this.link = new FolderLink(
      project.id,
      () => this.store.project,
      (hash) => assets.getBlob(hash),
      {
        onChange: (status) => (this.linkStatus = status),
      },
    );
    void this.link.init().catch(() => {});
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('pageshow', this.onPageShow);
    window.addEventListener('beforeunload', this.onBeforeUnload);
  }

  flush(): Promise<void> {
    return this.autosaver.flush();
  }

  async close(): Promise<void> {
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('pageshow', this.onPageShow);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    await this.autosaver.flush();
    this.autosaver.stop();
    this.versions.dispose();
    this.link.stop();
    this.releaseFiles();
  }
}

const cleanExitKey = (projectId: string) => `cbpm.cleanExit.${projectId}`;

function markCleanExit(projectId: string) {
  try {
    localStorage.setItem(cleanExitKey(projectId), new Date().toISOString());
  } catch {
    // Storage unavailable: the editor will ask instead.
  }
}

/** Whether the project was last left normally (and forgets it). */
export function takeCleanExit(projectId: string): boolean {
  try {
    const mark = localStorage.getItem(cleanExitKey(projectId));
    localStorage.removeItem(cleanExitKey(projectId));
    return mark !== null;
  } catch {
    return false;
  }
}

const KEY = Symbol('session');

export function setSessionContext(session: ProjectSession): ProjectSession {
  return setContext(KEY, session);
}

export function getSessionContext(): ProjectSession {
  const session = getContext<ProjectSession | undefined>(KEY);
  if (!session) throw new Error('getSessionContext() called outside an editor');
  return session;
}
