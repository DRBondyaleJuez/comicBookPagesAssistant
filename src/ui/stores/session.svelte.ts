import { getContext, setContext } from 'svelte';
import { DocumentStore } from '@core/commands';
import type { Project } from '@core/model';
import { Autosaver, type SaveState, type SaveTarget } from '@services/storage';

/** One open project: its document store plus autosave, alive while the editor is open. */
export class ProjectSession {
  saveState = $state<SaveState>('saved');
  saveError = $state<string | null>(null);
  readonly store: DocumentStore;
  private readonly autosaver: Autosaver;
  private readonly onHide = () => {
    if (document.visibilityState === 'hidden') void this.autosaver.flush();
  };
  private readonly onPageHide = () => void this.autosaver.flush();

  constructor(project: Project, target: SaveTarget) {
    this.store = new DocumentStore(project);
    this.autosaver = new Autosaver(this.store, target, {
      onState: (state, error) => {
        this.saveState = state;
        this.saveError = error instanceof Error ? error.message : error ? String(error) : null;
      },
    });
    this.autosaver.start();
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('pagehide', this.onPageHide);
  }

  flush(): Promise<void> {
    return this.autosaver.flush();
  }

  async close(): Promise<void> {
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('pagehide', this.onPageHide);
    await this.autosaver.flush();
    this.autosaver.stop();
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
