import {
  DEFAULT_RETENTION,
  snapshotsToPrune,
  type RetentionPolicy,
  type SnapshotInfo,
  type SnapshotKind,
} from '@core/history';
import {
  loadProject,
  newId,
  orderedPageIds,
  pageCount,
  type Page,
  type Project,
  type ProjectSettings,
} from '@core/model';
import type { CbpmDatabase } from './db';
import { projectBytes } from './projects';

/** A stored version of a project. */
export interface SnapshotRecord extends SnapshotInfo {
  projectId: string;
  /** Why an automatic version was taken (such as "Before applying a template"). */
  reason: string | null;
  pageCount: number;
  bytes: number;
  /** First page and the page settings, for the thumbnail. */
  cover?: Page;
  settings: ProjectSettings;
  project: Project;
}

/** A version for lists: everything but the project itself. */
export type SnapshotSummary = Omit<SnapshotRecord, 'project'>;

const RETENTION_KEY = 'snapshots.retention';

/** Saves, lists and prunes versions of projects in IndexedDB. */
export class SnapshotRepository {
  constructor(private readonly db: CbpmDatabase) {}

  /** Versions of a project, newest first. */
  async list(projectId: string): Promise<SnapshotSummary[]> {
    const records = await this.db.snapshots.where('projectId').equals(projectId).toArray();
    return records
      .map(({ project: _project, ...summary }) => summary)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async get(id: string): Promise<SnapshotRecord | undefined> {
    const record = await this.db.snapshots.get(id);
    return record && { ...record, project: loadProject(record.project) };
  }

  /** Stores a version of `project`, then prunes automatic ones the policy no longer keeps. */
  async add(
    project: Project,
    options: { name: string; kind: SnapshotKind; reason?: string | null; now?: Date },
  ): Promise<SnapshotSummary> {
    const firstPageId = orderedPageIds(project)[0];
    const record: SnapshotRecord = {
      id: newId('snapshot'),
      projectId: project.id,
      name: options.name,
      kind: options.kind,
      reason: options.reason ?? null,
      createdAt: (options.now ?? new Date()).toISOString(),
      pageCount: pageCount(project),
      bytes: projectBytes(project),
      cover: firstPageId ? project.pages[firstPageId] : undefined,
      settings: project.settings,
      project,
    };
    await this.db.snapshots.put(record);
    if (record.kind === 'auto') await this.prune(project.id, await this.retention());
    const { project: _project, ...summary } = record;
    return summary;
  }

  async rename(id: string, name: string): Promise<void> {
    const record = await this.db.snapshots.get(id);
    if (record) await this.db.snapshots.put({ ...record, name });
  }

  async delete(id: string): Promise<void> {
    await this.db.snapshots.delete(id);
  }

  /** Deletes every version of a project (when the project is deleted for good). */
  async deleteAll(projectId: string): Promise<void> {
    await this.db.snapshots.where('projectId').equals(projectId).delete();
  }

  /** Removes automatic versions the policy no longer keeps; returns how many went. */
  async prune(projectId: string, policy: RetentionPolicy, now = Date.now()): Promise<number> {
    const ids = snapshotsToPrune(await this.list(projectId), policy, now);
    await this.db.snapshots.bulkDelete(ids);
    return ids.length;
  }

  async retention(): Promise<RetentionPolicy> {
    const record = await this.db.settings.get(RETENTION_KEY);
    return (record?.value as RetentionPolicy | undefined) ?? DEFAULT_RETENTION;
  }

  async setRetention(policy: RetentionPolicy): Promise<void> {
    await this.db.settings.put({ key: RETENTION_KEY, value: policy });
  }

  /** Asset hashes the stored versions use, so the asset cleanup keeps them. */
  async referencedAssetHashes(): Promise<Set<string>> {
    const hashes = new Set<string>();
    await this.db.snapshots.each((record) => {
      for (const asset of Object.values(record.project.assets)) hashes.add(asset.hash);
    });
    return hashes;
  }
}
