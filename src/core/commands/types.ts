import type { Draft } from 'immer';
import type { z } from 'zod';
import type { Project } from '../model';

/** Who caused a change. Shown in history and used to undo an agent's work. */
export type CommandSource = 'ui' | 'api' | 'agent' | 'assistant' | 'system';

/** A serializable request to change the document. */
export interface Command<T extends string = string, P = unknown> {
  type: T;
  payload: P;
}

export interface CommandContext {
  /** Current time as an ISO string (injectable for tests). */
  now: string;
}

export interface CommandDefinition<T extends string = string, P = unknown, R = void> {
  type: T;
  /** Validates the payload before anything changes. */
  payload: z.ZodType<P>;
  /** Short human label for the history list, e.g. "Rename chapter". */
  label: (payload: P, project: Project) => string;
  /**
   * Consecutive commands with the same merge key, dispatched within the merge
   * window, become one undo step (slider drags, typing, nudges).
   */
  mergeKey?: (payload: P) => string | undefined;
  /** Mutates the Immer draft. Throw CommandError to reject. May return a result. */
  apply: (draft: Draft<Project>, payload: P, ctx: CommandContext) => R;
}

/** Errors are structured so the UI and AI agents can react to them. */
export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

export function defineCommand<T extends string, P, R = void>(
  def: CommandDefinition<T, P, R>,
): CommandDefinition<T, P, R> {
  return def;
}
