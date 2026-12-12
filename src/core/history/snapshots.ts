/**
 * Versions (snapshots) of a project: when to take automatic ones, which
 * operations deserve one first, and which old ones to let go.
 */
import type { CommandSource } from '../commands/types';

export type SnapshotKind = 'manual' | 'auto';

/** What a stored version looks like without its project (for lists). */
export interface SnapshotInfo {
  id: string;
  name: string;
  kind: SnapshotKind;
  /** ISO time. */
  createdAt: string;
}

/** How many automatic versions to keep; manual ones are never pruned. */
export interface RetentionPolicy {
  /** Most automatic versions kept (null: no limit). */
  maxAuto: number | null;
  /** Automatic versions older than this many days go (null: no limit). */
  maxAgeDays: number | null;
}

export const DEFAULT_RETENTION: RetentionPolicy = { maxAuto: 20, maxAgeDays: 30 };

export const RETENTION_CHOICES: { value: string; label: string; policy: RetentionPolicy }[] = [
  { value: '10', label: 'Last 10, up to a week', policy: { maxAuto: 10, maxAgeDays: 7 } },
  { value: '20', label: 'Last 20, up to a month', policy: { maxAuto: 20, maxAgeDays: 30 } },
  { value: '50', label: 'Last 50, up to three months', policy: { maxAuto: 50, maxAgeDays: 90 } },
  { value: 'all', label: 'All of them', policy: { maxAuto: null, maxAgeDays: null } },
];

/** Ids of automatic versions the policy no longer keeps. */
export function snapshotsToPrune(
  snapshots: readonly SnapshotInfo[],
  policy: RetentionPolicy,
  now: number,
): string[] {
  const auto = snapshots
    .filter((s) => s.kind === 'auto')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const out: string[] = [];
  auto.forEach((s, i) => {
    const tooMany = policy.maxAuto !== null && i >= policy.maxAuto;
    const tooOld =
      policy.maxAgeDays !== null && now - Date.parse(s.createdAt) > policy.maxAgeDays * 24 * 3600 * 1000;
    if (tooMany || tooOld) out.push(s.id);
  });
  return out;
}

/** Commands worth a version first: they change a lot at once. */
const DESTRUCTIVE = new Map<string, string>([
  ['layout.applyTemplate', 'Before applying a template'],
  ['settings.update', 'Before changing page settings'],
  ['script.import', 'Before importing a script'],
  ['project.importFile', 'Before importing pages'],
  ['project.restore', 'Before restoring a version'],
]);

/** Why a version should be taken before this command, or null. */
export function snapshotReason(commandType: string | undefined): string | null {
  return (commandType && DESTRUCTIVE.get(commandType)) ?? null;
}

export interface ActivityOptions {
  /** Active editing time between automatic versions. */
  intervalMs?: number;
  /** Pauses longer than this don't count as editing. */
  idleMs?: number;
  /** An agent that has been quiet this long starts a new session. */
  agentGapMs?: number;
}

/**
 * Counts active editing time for automatic versions: each change adds the
 * time since the previous change, unless that gap was an idle pause. Also
 * notices when an agent starts working, so a version can be taken first.
 */
export class EditActivity {
  private last: number | null = null;
  private active = 0;
  private lastAgent: number | null = null;
  readonly intervalMs: number;
  readonly idleMs: number;
  readonly agentGapMs: number;

  constructor(options: ActivityOptions = {}) {
    this.intervalMs = options.intervalMs ?? 30 * 60 * 1000;
    this.idleMs = options.idleMs ?? 2 * 60 * 1000;
    this.agentGapMs = options.agentGapMs ?? 10 * 60 * 1000;
  }

  /** Active editing time since the last version. */
  get activeMs(): number {
    return this.active;
  }

  /**
   * Records a change. Returns whether an automatic version is due, and
   * whether this change starts an agent session.
   */
  note(now: number, source: CommandSource): { due: boolean; agentSession: boolean } {
    if (this.last !== null) {
      const gap = now - this.last;
      if (gap > 0 && gap <= this.idleMs) this.active += gap;
    }
    this.last = now;
    let agentSession = false;
    if (source === 'agent' || source === 'assistant') {
      agentSession = this.lastAgent === null || now - this.lastAgent > this.agentGapMs;
      this.lastAgent = now;
    }
    return { due: this.active >= this.intervalMs, agentSession };
  }

  /** Starts counting again after a version was taken. */
  reset(): void {
    this.active = 0;
  }
}
