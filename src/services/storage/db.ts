import Dexie, { type Table } from 'dexie';
import type { Page, Project, ProjectSettings } from '@core/model';
import type { SnapshotRecord } from './snapshots';

/** Lightweight row for the home screen, so listing never loads whole projects. */
export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  pageCount: number;
  chapterCount: number;
  /** Size of the project JSON in bytes (assets are counted separately). */
  bytes: number;
  settings: ProjectSettings;
  /** First page, used to draw the cover thumbnail. */
  cover?: Page;
}

export interface ProjectRecord {
  id: string;
  project: Project;
}

/** Latest unsaved state, written on every change and cleared by a full save. */
export interface PendingRecord {
  id: string;
  savedAt: string;
  project: Project;
}

export interface AssetRecord {
  /** SHA-256 hex of the bytes. */
  hash: string;
  data: ArrayBuffer;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  /** Whether any pixel is see-through (unknown for assets stored before it was recorded). */
  hasAlpha?: boolean;
  createdAt: string;
}

/** A small preview of an asset, keyed by the asset's hash. */
export interface ThumbnailRecord {
  hash: string;
  data: ArrayBuffer;
  mime: string;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

export class CbpmDatabase extends Dexie {
  projects!: Table<ProjectRecord, string>;
  summaries!: Table<ProjectSummary, string>;
  pending!: Table<PendingRecord, string>;
  assets!: Table<AssetRecord, string>;
  settings!: Table<SettingRecord, string>;
  thumbnails!: Table<ThumbnailRecord, string>;
  snapshots!: Table<SnapshotRecord, string>;

  constructor(name = 'comic-book-panel-manager') {
    super(name);
    this.version(1).stores({
      projects: 'id',
      summaries: 'id, updatedAt, name',
      pending: 'id',
      assets: 'hash, createdAt',
      settings: 'key',
    });
    this.version(2).stores({ thumbnails: 'hash' });
    this.version(3).stores({ snapshots: 'id, projectId, createdAt' });
    // Lets a save drop an older unsaved copy without reading the whole project back.
    this.version(4).stores({ pending: 'id, [id+project.updatedAt]' });
  }
}

let shared: CbpmDatabase | null = null;

/** The app-wide database instance. */
export function getDatabase(): CbpmDatabase {
  shared ??= new CbpmDatabase();
  return shared;
}
