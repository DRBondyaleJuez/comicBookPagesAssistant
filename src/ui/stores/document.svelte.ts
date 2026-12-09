import { getContext, setContext } from 'svelte';
import {
  CommandError,
  DocumentStore,
  type ChangeEvent,
  type CommandDefinition,
  type DispatchOptions,
  type HistoryEntry,
  type Transaction,
} from '@core/commands';
import type { Project } from '@core/model';
import { toasts } from '../components/toast.svelte';

/**
 * Svelte-reactive view of the DocumentStore. Components read `doc.project`
 * and change it only through `doc.run()` / `doc.transaction()`.
 */
export class DocumentState {
  project = $state.raw<Project>() as Project;
  canUndo = $state(false);
  canRedo = $state(false);
  undoLabel = $state<string | undefined>();
  redoLabel = $state<string | undefined>();
  lastChange = $state.raw<ChangeEvent | null>(null);
  /** Undo steps (oldest first, then redo steps) and how many are applied. */
  history = $state.raw<{ entries: readonly HistoryEntry[]; index: number }>({ entries: [], index: 0 });

  readonly store: DocumentStore;

  constructor(store: DocumentStore) {
    this.store = store;
    this.sync();
    store.subscribe((event) => {
      this.lastChange = event;
      this.sync();
    });
  }

  private sync() {
    const { entries, index } = this.store.history;
    this.project = this.store.project;
    this.canUndo = this.store.canUndo;
    this.canRedo = this.store.canRedo;
    this.undoLabel = entries[index - 1]?.label;
    this.redoLabel = entries[index]?.label;
    this.history = { entries, index };
  }

  /** Undoes or redoes until `index` steps are applied. */
  jumpTo(index: number) {
    this.store.jumpTo(index);
  }

  /** Runs a command; shows a toast and returns undefined if it is rejected. */
  run<P, R>(
    def: CommandDefinition<string, P, R>,
    payload: NoInfer<P>,
    options?: DispatchOptions,
  ): R | undefined {
    return this.guard(() => this.store.run(def, payload, options));
  }

  transaction<T>(label: string, fn: (tx: Transaction) => T): T | undefined {
    return this.guard(() => this.store.transaction(label, fn));
  }

  undo() {
    this.store.undo();
  }

  redo() {
    this.store.redo();
  }

  private guard<T>(fn: () => T): T | undefined {
    try {
      return fn();
    } catch (err) {
      if (err instanceof CommandError) {
        toasts.show(err.hint ? `${err.message}. ${err.hint}` : err.message, { kind: 'warning' });
        return undefined;
      }
      throw err;
    }
  }
}

const KEY = Symbol('document');

export function setDocumentContext(state: DocumentState): DocumentState {
  return setContext(KEY, state);
}

export function getDocumentContext(): DocumentState {
  const state = getContext<DocumentState | undefined>(KEY);
  if (!state) throw new Error('getDocumentContext() called outside an editor');
  return state;
}
