import { loadProject, orderedPageIds, pageCount, newId, type Project, type ProjectId } from '@core/model';
import type { CbpmDatabase, PendingRecord, ProjectSummary } from './db';
import type { SnapshotRecord } from './snapshots';

const encoder = new TextEncoder();

export function projectBytes(project: Project): number {
  return encoder.encode(JSON.stringify(project)).byteLength;
}

export function summarize(project: Project): ProjectSummary {
  const firstPageId = orderedPageIds(project)[0];
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    pageCount: pageCount(project),
    chapterCount: project.chapters.length,
    bytes: projectBytes(project),
    settings: project.settings,
    cover: firstPageId ? project.pages[firstPageId] : undefined,
  };
}

export interface LoadedProject {
  project: Project;
  /** True when only unsaved changes existed (no full save), so they were opened. */
  recovered: boolean;
  /** Unsaved changes from a previous session, newer than the saved project, to offer back. */
  pending?: { project: Project; savedAt: string };
}

export interface DeletedProject {
  project: Project;
  pending?: PendingRecord;
  snapshots?: SnapshotRecord[];
}

/** Reads and writes whole projects in IndexedDB. */
export class ProjectRepository {
  constructor(private readonly db: CbpmDatabase) {}

  async list(): Promise<ProjectSummary[]> {
    return this.db.summaries.orderBy('updatedAt').reverse().toArray();
  }

  /**
   * Loads a project. Unsaved changes newer than the full save (after a crash)
   * come back as `pending` for the editor to offer; if there is no full save,
   * they are opened directly.
   */
  async load(id: string): Promise<LoadedProject | undefined> {
    const [record, pending] = await Promise.all([this.db.projects.get(id), this.db.pending.get(id)]);
    if (pending && !record) return { project: loadProject(pending.project), recovered: true };
    if (!record) return undefined;
    const loaded: LoadedProject = { project: loadProject(record.project), recovered: false };
    if (pending && pending.project.updatedAt > record.project.updatedAt) {
      loaded.pending = { project: loadProject(pending.project), savedAt: pending.savedAt };
    }
    return loaded;
  }

  /** Forgets unsaved changes from a previous session. */
  async discardPending(id: string): Promise<void> {
    await this.db.pending.delete(id);
  }

  /** Saves the project and its summary atomically and clears the pending slot. */
  async save(project: Project): Promise<void> {
    await this.db.transaction('rw', [this.db.projects, this.db.summaries, this.db.pending], async () => {
      await this.db.projects.put({ id: project.id, project });
      await this.db.summaries.put(summarize(project));
      const pending = await this.db.pending.get(project.id);
      if (pending && pending.project.updatedAt <= project.updatedAt) await this.db.pending.delete(project.id);
    });
  }

  /** Fast write of the latest state, used between full saves for crash recovery. */
  async savePending(project: Project): Promise<void> {
    await this.db.pending.put({ id: project.id, savedAt: new Date().toISOString(), project });
  }

  /** Deletes a project with its unsaved copy and versions; `restore` brings them all back. */
  async delete(id: string): Promise<DeletedProject | undefined> {
    return this.db.transaction('rw', ['projects', 'summaries', 'pending', 'snapshots'], async () => {
      const record = await this.db.projects.get(id);
      if (!record) return undefined;
      const pending = await this.db.pending.get(id);
      const snapshots = await this.db.snapshots.where('projectId').equals(id).toArray();
      await Promise.all([
        this.db.projects.delete(id),
        this.db.summaries.delete(id),
        this.db.pending.delete(id),
        this.db.snapshots.where('projectId').equals(id).delete(),
      ]);
      return { project: record.project, pending, snapshots };
    });
  }

  async restore(deleted: DeletedProject): Promise<void> {
    await this.save(deleted.project);
    if (deleted.pending) await this.db.pending.put(deleted.pending);
    if (deleted.snapshots?.length) await this.db.snapshots.bulkPut(deleted.snapshots);
  }

  async rename(id: string, name: string): Promise<Project | undefined> {
    const loaded = await this.load(id);
    if (!loaded) return undefined;
    const project = { ...loaded.project, name, updatedAt: new Date().toISOString() };
    await this.save(project);
    return project;
  }

  /** Copies a project under a new id. Page and element ids are per-project, so they can stay. */
  async duplicate(id: string, name?: string): Promise<Project | undefined> {
    const loaded = await this.load(id);
    if (!loaded) return undefined;
    const now = new Date().toISOString();
    const project: Project = {
      ...structuredClone(loaded.project),
      id: newId('project') as ProjectId,
      name: name ?? `${loaded.project.name} (copy)`,
      createdAt: now,
      updatedAt: now,
    };
    await this.save(project);
    return project;
  }

  /** Every asset hash referenced by any saved project (used for garbage collection). */
  async referencedAssetHashes(): Promise<Set<string>> {
    const hashes = new Set<string>();
    await this.db.projects.each((record) => {
      for (const asset of Object.values(record.project.assets)) hashes.add(asset.hash);
    });
    await this.db.pending.each((record) => {
      for (const asset of Object.values(record.project.assets)) hashes.add(asset.hash);
    });
    // Saved versions keep the images they show.
    await this.db.snapshots.each((record) => {
      for (const asset of Object.values(record.project.assets)) hashes.add(asset.hash);
    });
    return hashes;
  }
}
