import type { DocumentStore } from '@core/commands';
import type { Project } from '@core/model';

export type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';

export interface SaveTarget {
  save(project: Project): Promise<void>;
  savePending(project: Project): Promise<void>;
}

export interface AutosaveOptions {
  /** Save after this much quiet time. */
  debounceMs?: number;
  /** Never wait longer than this while changes keep coming. */
  maxWaitMs?: number;
  onState?: (state: SaveState, error?: unknown) => void;
}

/**
 * Saves the project after edits: writes a pending copy right away for crash
 * recovery, and a full save once editing pauses (1 s idle, 10 s at most).
 */
export class Autosaver {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstChangeAt: number | null = null;
  private chain: Promise<void> = Promise.resolve();
  private unsubscribe: (() => void) | undefined;
  private dirty = false;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  state: SaveState = 'saved';

  constructor(
    private readonly store: DocumentStore,
    private readonly target: SaveTarget,
    private readonly options: AutosaveOptions = {},
  ) {
    this.debounceMs = options.debounceMs ?? 1000;
    this.maxWaitMs = options.maxWaitMs ?? 10_000;
  }

  start(): void {
    this.unsubscribe?.();
    this.unsubscribe = this.store.subscribe((event) => {
      if (event.origin === 'replace') return;
      this.markDirty();
    });
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    clearTimeout(this.timer);
  }

  /** Saves immediately if there are unsaved changes. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.dirty) return this.chain;
    this.dirty = false;
    this.firstChangeAt = null;
    const project = this.store.project;
    this.setState('saving');
    this.chain = this.chain
      .then(() => this.target.save(project))
      .then(
        () => {
          if (!this.dirty) this.setState('saved');
        },
        (error: unknown) => {
          this.dirty = true;
          this.setState('error', error);
        },
      );
    return this.chain;
  }

  private markDirty() {
    this.dirty = true;
    this.setState('unsaved');
    const project = this.store.project;
    this.chain = this.chain.then(() => this.target.savePending(project)).catch(() => {});

    const now = Date.now();
    this.firstChangeAt ??= now;
    const waited = now - this.firstChangeAt;
    const delay = Math.max(0, Math.min(this.debounceMs, this.maxWaitMs - waited));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  private setState(state: SaveState, error?: unknown) {
    this.state = state;
    this.options.onState?.(state, error);
  }
}
