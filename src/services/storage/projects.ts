import { loadProject, orderedPageIds, pageCount, newId, type Project, type ProjectId } from '@core/model';
import type { CbpmDatabase, PendingRecord, ProjectSummary } from './db';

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
  /** True when unsaved changes from a previous session were restored. */
  recovered: boolean;
}

export interface DeletedProject {
  project: Project;
  pending?: PendingRecord;
}

/** Reads and writes whole projects in IndexedDB. */
export class ProjectRepository {
  constructor(private readonly db: CbpmDatabase) {}

  async list(): Promise<ProjectSummary[]> {
    return this.db.summaries.orderBy('updatedAt').reverse().toArray();
  }

  async load(id: string): Promise<LoadedProject | undefined> {
    const [record, pending] = await Promise.all([this.db.projects.get(id), this.db.pending.get(id)]);
    if (pending && (!record || pending.project.updatedAt > record.project.updatedAt)) {
      return { project: loadProject(pending.project), recovered: true };
    }
    return record ? { project: loadProject(record.project), recovered: false } : undefined;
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

  async delete(id: string): Promise<DeletedProject | undefined> {
    return this.db.transaction('rw', [this.db.projects, this.db.summaries, this.db.pending], async () => {
      const record = await this.db.projects.get(id);
      if (!record) return undefined;
      const pending = await this.db.pending.get(id);
      await Promise.all([
        this.db.projects.delete(id),
        this.db.summaries.delete(id),
        this.db.pending.delete(id),
      ]);
      return { project: record.project, pending };
    });
  }

  async restore(deleted: DeletedProject): Promise<void> {
    await this.save(deleted.project);
    if (deleted.pending) await this.db.pending.put(deleted.pending);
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
    return hashes;
  }
}
