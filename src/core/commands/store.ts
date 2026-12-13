import { Immer, enablePatches, type Draft, type Patch } from 'immer';
import type { PageId } from '../model';
import type { Project } from '../model';
import {
  CommandError,
  type Command,
  type CommandContext,
  type CommandDefinition,
  type CommandSource,
} from './types';
import { getCommand } from './registry';

enablePatches();
const immer = new Immer({ autoFreeze: true });

export interface HistoryEntry {
  id: number;
  label: string;
  source: CommandSource;
  time: number;
  mergeKey?: string;
  patches: Patch[];
  inverse: Patch[];
}

/** What a change touched, derived from the patch paths. */
export interface AffectedParts {
  meta: boolean;
  settings: boolean;
  chapters: boolean;
  assets: boolean;
  pages: PageId[];
}

export type ChangeOrigin = 'dispatch' | 'undo' | 'redo' | 'replace';

export interface ChangeEvent {
  project: Project;
  previous: Project;
  origin: ChangeOrigin;
  source: CommandSource;
  label: string;
  /** The command's type for a single dispatched command (not undo, redo or transactions). */
  commandType?: string;
  affected: AffectedParts;
}

export type ChangeListener = (event: ChangeEvent) => void;

/**
 * Keeps derived parts of the document in step after every command (such as
 * balloons following the panel they are attached to). It sees the result and
 * the previous project and returns more changes to make, or null. Its
 * changes join the command's undo step.
 */
export type Fixup = (
  next: Project,
  previous: Project,
  affected: AffectedParts,
) => ((draft: Draft<Project>) => void) | null;

const fixups: Fixup[] = [];

/** Adds a fixup run after every dispatch and transaction. */
export function registerFixup(fixup: Fixup): void {
  if (!fixups.includes(fixup)) fixups.push(fixup);
}

export interface DispatchOptions {
  source?: CommandSource;
  /** Overrides the label of the history entry. */
  label?: string;
}

export interface Transaction {
  /** The working copy, including changes made earlier in this transaction. */
  readonly project: Draft<Project>;
  dispatch<R = unknown>(command: Command): R;
  /** Typed form of dispatch: run(renameChapter, { chapterId, title }). */
  run<P, R>(def: CommandDefinition<string, P, R>, payload: NoInfer<P>): R;
}

export interface DocumentStoreOptions {
  historyLimit?: number;
  mergeWindowMs?: number;
  clock?: () => number;
}

/**
 * Holds the current project immutably. All changes go through dispatch() or
 * transaction(); each becomes one undoable history entry.
 */
export class DocumentStore {
  private current: Project;
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private listeners = new Set<ChangeListener>();
  private nextEntryId = 1;
  private readonly historyLimit: number;
  private readonly mergeWindowMs: number;
  private readonly clock: () => number;

  constructor(project: Project, options: DocumentStoreOptions = {}) {
    this.current = immer.produce(project, () => {});
    this.historyLimit = options.historyLimit ?? 200;
    this.mergeWindowMs = options.mergeWindowMs ?? 500;
    this.clock = options.clock ?? Date.now;
  }

  get project(): Project {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Undo entries, oldest first, then redo entries; `index` is the count of applied entries. */
  get history(): { entries: readonly HistoryEntry[]; index: number } {
    return { entries: [...this.past, ...[...this.future].reverse()], index: this.past.length };
  }

  /** Undoes or redoes until `index` entries are applied (a click in the history list). */
  jumpTo(index: number): void {
    const target = Math.max(0, Math.min(index, this.past.length + this.future.length));
    while (this.past.length > target && this.undo());
    while (this.past.length < target && this.redo());
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Applies one command as one undo step and returns the command's result. */
  dispatch<R = unknown>(command: Command, options: DispatchOptions = {}): R {
    const def = getCommand(command.type);
    const payload = this.validate(command);
    const label = options.label ?? def.label(payload, this.current);
    let result: unknown;
    this.commit(
      (draft, ctx) => {
        result = def.apply(draft, payload, ctx);
      },
      { label, source: options.source ?? 'ui', mergeKey: def.mergeKey?.(payload), commandType: def.type },
    );
    return result as R;
  }

  /** Typed form of dispatch: store.run(renameChapter, { chapterId, title }). */
  run<P, R>(def: CommandDefinition<string, P, R>, payload: NoInfer<P>, options: DispatchOptions = {}): R {
    return this.dispatch<R>({ type: def.type, payload }, options);
  }

  /**
   * Runs several commands as a single undo step. If any command throws, nothing
   * changes. The callback must be synchronous.
   */
  transaction<T>(label: string, fn: (tx: Transaction) => T, options: Omit<DispatchOptions, 'label'> = {}): T {
    let result: T | undefined;
    this.commit(
      (draft, ctx) => {
        const tx: Transaction = {
          project: draft,
          dispatch: <R>(command: Command): R => {
            const def = getCommand(command.type);
            return def.apply(draft, this.validate(command), ctx) as R;
          },
          run: <P, R>(def: CommandDefinition<string, P, R>, payload: NoInfer<P>): R =>
            tx.dispatch<R>({ type: def.type, payload }),
        };
        result = fn(tx);
      },
      { label, source: options.source ?? 'ui' },
    );
    return result as T;
  }

  undo(): boolean {
    const entry = this.past.pop();
    if (!entry) return false;
    const previous = this.current;
    this.current = immer.applyPatches(this.current, entry.inverse);
    this.future.push(entry);
    this.emit({ previous, origin: 'undo', source: entry.source, label: entry.label, patches: entry.inverse });
    return true;
  }

  redo(): boolean {
    const entry = this.future.pop();
    if (!entry) return false;
    const previous = this.current;
    this.current = immer.applyPatches(this.current, entry.patches);
    this.past.push(entry);
    this.emit({ previous, origin: 'redo', source: entry.source, label: entry.label, patches: entry.patches });
    return true;
  }

  /** Replaces the whole document (e.g. after loading) and clears history. */
  replace(project: Project, source: CommandSource = 'system'): void {
    const previous = this.current;
    this.current = immer.produce(project, () => {});
    this.past = [];
    this.future = [];
    this.notify({
      project: this.current,
      previous,
      origin: 'replace',
      source,
      label: 'Open project',
      affected: {
        meta: true,
        settings: true,
        chapters: true,
        assets: true,
        pages: Object.keys(project.pages) as PageId[],
      },
    });
  }

  /** Stops merging the next command into the previous undo step. */
  breakMerge(): void {
    const last = this.past.at(-1);
    if (last) last.mergeKey = undefined;
  }

  private validate(command: Command): unknown {
    const def = getCommand(command.type);
    const parsed = def.payload.safeParse(command.payload);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path.length ? ` at ${issue.path.join('.')}` : '';
      throw new CommandError(
        'invalid-payload',
        `${command.type}: ${issue?.message ?? 'invalid payload'}${where}`,
      );
    }
    return parsed.data;
  }

  private commit(
    recipe: (draft: Draft<Project>, ctx: CommandContext) => void,
    meta: { label: string; source: CommandSource; mergeKey?: string; commandType?: string },
  ): void {
    const { commandType, ...entryMeta } = meta;
    const time = this.clock();
    const ctx: CommandContext = { now: new Date(time).toISOString() };
    let [produced, changes, undoChanges] = immer.produceWithPatches(this.current, (draft) => {
      recipe(draft, ctx);
    });
    if (changes.length === 0) return;
    for (const fixup of fixups) {
      const fix = fixup(produced, this.current, affectedBy(changes));
      if (!fix) continue;
      const [fixed, more, undoMore] = immer.produceWithPatches(produced, fix);
      produced = fixed;
      changes = [...changes, ...more];
      undoChanges = [...undoMore, ...undoChanges];
    }

    // Stamp updatedAt as part of the same undo step.
    const stamp: Patch = { op: 'replace', path: ['updatedAt'], value: ctx.now };
    const unstamp: Patch = { op: 'replace', path: ['updatedAt'], value: this.current.updatedAt };
    const next = immer.applyPatches(produced, [stamp]);
    const patches = [...changes, stamp];
    const inverse = [unstamp, ...undoChanges];

    const previous = this.current;
    this.current = next;
    this.future = [];

    const last = this.past.at(-1);
    // A "drag:" key names one pointer gesture: it merges however long the pointer rests.
    const inWindow = !!last && (time - last.time <= this.mergeWindowMs || !!meta.mergeKey?.includes('drag:'));
    if (meta.mergeKey && last && last.mergeKey === meta.mergeKey && inWindow) {
      last.patches = [...last.patches, ...patches];
      last.inverse = [...inverse, ...last.inverse];
      last.time = time;
    } else {
      this.past.push({ id: this.nextEntryId++, time, patches, inverse, ...entryMeta });
      if (this.past.length > this.historyLimit) this.past.shift();
    }

    this.emit({ previous, origin: 'dispatch', source: meta.source, label: meta.label, patches, commandType });
  }

  /** Tells every listener, even when one fails: a broken view must not stop autosave. */
  private notify(event: ChangeEvent) {
    const errors: unknown[] = [];
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (err) {
        errors.push(err);
      }
    }
    if (errors.length) throw errors[0];
  }

  private emit(e: {
    previous: Project;
    origin: ChangeOrigin;
    source: CommandSource;
    label: string;
    patches: Patch[];
    commandType?: string;
  }) {
    const event: ChangeEvent = {
      project: this.current,
      previous: e.previous,
      origin: e.origin,
      source: e.source,
      label: e.label,
      ...(e.commandType ? { commandType: e.commandType } : {}),
      affected: affectedBy(e.patches),
    };
    this.notify(event);
  }
}

export function affectedBy(patches: readonly Patch[]): AffectedParts {
  const pages = new Set<PageId>();
  const out: AffectedParts = { meta: false, settings: false, chapters: false, assets: false, pages: [] };
  for (const p of patches) {
    const [root, key] = p.path;
    if (root === 'pages') {
      if (key !== undefined) pages.add(key as PageId);
      else out.chapters = true;
    } else if (root === 'settings') out.settings = true;
    else if (root === 'chapters') out.chapters = true;
    else if (root === 'assets') out.assets = true;
    else if (root !== 'updatedAt') out.meta = true;
  }
  out.pages = [...pages];
  return out;
}
