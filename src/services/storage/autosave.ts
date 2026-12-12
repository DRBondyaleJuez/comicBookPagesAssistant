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
 * Writing a copy takes time on the main thread (about 30 ms for a 300-page
 * comic), so after each one recovery copies rest this many times as long:
 * they never take more than a tenth of the time while changes keep coming.
 */
const RECOVERY_REST = 9;
const MAX_RECOVERY_REST_MS = 1000;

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
  /** Set while a recovery copy is being written, and while the next one has to wait. */
  private recovering = false;
  private recoveryStale = false;
  private recoveryTimer: ReturnType<typeof setTimeout> | undefined;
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
    clearTimeout(this.recoveryTimer);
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
    if (this.recovering) this.recoveryStale = true;
    else this.writeRecoveryCopy();

    const now = Date.now();
    this.firstChangeAt ??= now;
    const waited = now - this.firstChangeAt;
    const delay = Math.max(0, Math.min(this.debounceMs, this.maxWaitMs - waited));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  private writeRecoveryCopy() {
    this.recovering = true;
    this.recoveryStale = false;
    let cost = 0;
    this.chain = this.chain
      .then(async () => {
        const started = performance.now();
        await this.target.savePending(this.store.project);
        cost = performance.now() - started;
      })
      .catch(() => {})
      .then(() => {
        this.recoveryTimer = setTimeout(
          () => {
            this.recovering = false;
            // A full save in the meantime covers the changes that waited.
            if (this.recoveryStale && this.dirty) this.writeRecoveryCopy();
          },
          Math.min(cost * RECOVERY_REST, MAX_RECOVERY_REST_MS),
        );
      });
  }

  private setState(state: SaveState, error?: unknown) {
    this.state = state;
    this.options.onState?.(state, error);
  }
}
