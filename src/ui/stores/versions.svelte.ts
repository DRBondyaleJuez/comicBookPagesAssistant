import { restoreVersion, type DocumentStore } from '@core/commands';
import { EditActivity, snapshotReason, type RetentionPolicy, DEFAULT_RETENTION } from '@core/history';
import { safeFileName } from '@core/export';
import type { Project } from '@core/model';
import { downloadBlob } from '@services/export';
import { writeCbpm } from '@services/files';
import {
  AssetService,
  getDatabase,
  SnapshotRepository,
  type SnapshotRecord,
  type SnapshotSummary,
} from '@services/storage';

/**
 * The versions of the open project: named ones the user saves, automatic ones
 * after 30 minutes of editing, before big changes (templates, page settings,
 * script imports, restores) and when an agent starts working.
 */
export class VersionState {
  versions = $state.raw<SnapshotSummary[]>([]);
  retention = $state.raw<RetentionPolicy>(DEFAULT_RETENTION);
  private readonly activity = new EditActivity();
  private readonly unsubscribe: () => void;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: DocumentStore,
    private readonly repo: SnapshotRepository = new SnapshotRepository(getDatabase()),
  ) {
    this.unsubscribe = store.subscribe((event) => {
      if (event.origin !== 'dispatch') return;
      const reason = snapshotReason(event.commandType);
      if (reason) void this.take(event.previous, reason, 'auto', reason);
      const { due, agentSession } = this.activity.note(Date.now(), event.source);
      if (agentSession)
        void this.take(event.previous, 'Before agent changes', 'auto', 'An agent started editing');
      if (due) {
        this.activity.reset();
        void this.take(event.project, 'Automatic version', 'auto', '30 minutes of editing');
      }
    });
    void this.refresh();
    void this.repo.retention().then((r) => (this.retention = r));
  }

  dispose() {
    this.unsubscribe();
  }

  /** Saves the project as it is now under a name. */
  save(name: string): Promise<SnapshotSummary> {
    return this.take(this.store.project, name.trim() || 'Untitled version', 'manual', null);
  }

  /** Writes are queued so the list always ends up complete. */
  private take(project: Project, name: string, kind: 'manual' | 'auto', reason: string | null) {
    const next = this.chain.then(async () => {
      const summary = await this.repo.add(project, { name, kind, reason });
      await this.refresh();
      return summary;
    });
    this.chain = next.catch(() => {});
    return next;
  }

  async refresh() {
    this.versions = await this.repo.list(this.store.project.id);
  }

  get(id: string): Promise<SnapshotRecord | undefined> {
    return this.repo.get(id);
  }

  /** Brings a version back as one undoable change (a version of the current state is taken first). */
  async restore(id: string): Promise<boolean> {
    const record = await this.repo.get(id);
    if (!record) return false;
    this.store.run(restoreVersion, { project: record.project, name: record.name });
    return true;
  }

  async rename(id: string, name: string) {
    await this.repo.rename(id, name.trim() || 'Untitled version');
    await this.refresh();
  }

  async remove(id: string) {
    await this.repo.delete(id);
    await this.refresh();
  }

  async setRetention(policy: RetentionPolicy) {
    this.retention = policy;
    await this.repo.setRetention(policy);
    await this.repo.prune(this.store.project.id, policy);
    await this.refresh();
  }

  /** Downloads a version as a .cbpm file with its images and fonts. */
  async exportCbpm(id: string): Promise<{ missing: number } | null> {
    const record = await this.repo.get(id);
    if (!record) return null;
    const assets = new AssetService(getDatabase());
    const { blob, missing } = await writeCbpm(record.project, { kind: 'project' }, (hash) =>
      assets.getBlob(hash),
    );
    downloadBlob(blob, `${safeFileName(`${record.project.name} - ${record.name}`, 'version')}.cbpm`);
    return { missing: missing.length };
  }
}
