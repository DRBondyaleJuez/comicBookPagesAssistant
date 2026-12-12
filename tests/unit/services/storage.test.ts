import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentStore, renameProject, setPageNotes } from '@core/commands';
import { createProject, newId, orderedPageIds, type Project } from '@core/model';
import {
  AssetService,
  CbpmDatabase,
  ProjectRepository,
  SnapshotRepository,
  deleteUnusedFiles,
  isQuotaError,
  onStorageFull,
  sha256Hex,
  watchQuota,
} from '@services/storage';

let db: CbpmDatabase;
let repo: ProjectRepository;

beforeEach(() => {
  db = new CbpmDatabase(`test-${Math.random()}`);
  repo = new ProjectRepository(db);
});

afterEach(async () => {
  await db.delete();
});

const later = (p: Project, ms = 1000): Project => ({
  ...p,
  updatedAt: new Date(Date.parse(p.updatedAt) + ms).toISOString(),
});

describe('ProjectRepository', () => {
  it('saves, lists and loads projects', async () => {
    const a = createProject({ name: 'Alpha', chapters: 2, pagesPerChapter: 3 });
    const b = later(createProject({ name: 'Beta' }));
    await repo.save(a);
    await repo.save(b);

    const list = await repo.list();
    expect(list.map((s) => s.name)).toEqual(['Beta', 'Alpha']);
    expect(list[1]).toMatchObject({ pageCount: 6, chapterCount: 2 });
    expect(list[1]?.bytes).toBeGreaterThan(100);
    expect(list[1]?.cover?.id).toBe(orderedPageIds(a)[0]);

    const loaded = await repo.load(a.id);
    expect(loaded).toEqual({ project: a, recovered: false });
    expect(await repo.load('prj_missing')).toBeUndefined();
  });

  it('offers a newer pending copy and clears it on the next save', async () => {
    const project = createProject({ name: 'Crashy' });
    await repo.save(project);
    const edited = later({ ...project, name: 'Crashy (edited)' });
    await repo.savePending(edited);

    const loaded = await repo.load(project.id);
    expect(loaded?.recovered).toBe(false);
    expect(loaded?.project.name).toBe('Crashy');
    expect(loaded?.pending?.project.name).toBe('Crashy (edited)');

    await repo.save(edited);
    expect((await repo.load(project.id))?.pending).toBeUndefined();
    expect(await db.pending.count()).toBe(0);
  });

  it('opens a pending copy directly when there is no full save, and can discard one', async () => {
    const project = createProject({ name: 'Unsaved' });
    await repo.savePending(project);
    expect((await repo.load(project.id))?.recovered).toBe(true);

    const saved = createProject({ name: 'Saved' });
    await repo.save(saved);
    await repo.savePending(later({ ...saved, name: 'Edited' }));
    await repo.discardPending(saved.id);
    expect((await repo.load(saved.id))?.pending).toBeUndefined();
  });

  it('ignores a stale pending copy', async () => {
    const project = createProject({ name: 'Fresh' });
    await repo.savePending(project);
    const newer = later({ ...project, name: 'Newer' });
    await repo.save(newer);
    expect((await repo.load(project.id))?.project.name).toBe('Newer');
  });

  it('deletes and restores', async () => {
    const project = createProject({ name: 'Undoable' });
    await repo.save(project);
    const deleted = await repo.delete(project.id);
    expect(await repo.list()).toEqual([]);
    await repo.restore(deleted!);
    expect((await repo.load(project.id))?.project).toEqual(project);
  });

  it('renames and duplicates', async () => {
    const project = createProject({ name: 'Original' });
    await repo.save(project);
    await repo.rename(project.id, 'Renamed');
    const copy = await repo.duplicate(project.id);
    expect(copy?.name).toBe('Renamed (copy)');
    expect(copy?.id).not.toBe(project.id);
    expect((await repo.list()).map((s) => s.name).sort()).toEqual(['Renamed', 'Renamed (copy)']);
  });
});

describe('AssetService', () => {
  const dims = async () => ({ width: 64, height: 32 });

  it('stores bytes once per hash', async () => {
    const assets = new AssetService(db, dims);
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const a = await assets.put(new Blob([bytes], { type: 'image/png' }));
    const b = await assets.put(new Blob([bytes], { type: 'image/png' }));
    expect(a.hash).toBe(b.hash);
    expect(a.hash).toBe(await sha256Hex(bytes.buffer));
    expect(a).toMatchObject({ mime: 'image/png', bytes: 4, width: 64, height: 32 });
    expect(await db.assets.count()).toBe(1);

    const blob = await assets.getBlob(a.hash);
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes);
    expect(await assets.usage()).toEqual({ count: 1, bytes: 4 });
  });

  it('takes known dimensions and keeps thumbnails until the asset is collected', async () => {
    const assets = new AssetService(db, () => Promise.reject(new Error('not decoded')));
    const a = await assets.put(new Blob([new Uint8Array([9])], { type: 'image/png' }), {
      width: 10,
      height: 20,
      hasAlpha: true,
    });
    expect(a).toMatchObject({ width: 10, height: 20, hasAlpha: true });
    await assets.putThumbnail(a.hash, new Blob([new Uint8Array([7, 7])], { type: 'image/webp' }));
    const thumb = await assets.getThumbnail(a.hash);
    expect(thumb?.type).toBe('image/webp');
    expect(new Uint8Array(await thumb!.arrayBuffer())).toEqual(new Uint8Array([7, 7]));
    await deleteUnusedFiles(db, { minAgeMs: 0 });
    expect(await assets.getThumbnail(a.hash)).toBeUndefined();
  });
});

describe('deleting unused files', () => {
  const file = (n: number) => new Blob([new Uint8Array([n])]);
  const ref = (hash: string) => {
    const id = newId('asset');
    const rest = { mime: 'image/png', bytes: 1, width: 1, height: 1, hasAlpha: false, createdAt: '' };
    return { [id]: { id, hash, name: 'a.png', ...rest } };
  };

  it('keeps what comics, unsaved copies, versions, fonts and templates use', async () => {
    const assets = new AssetService(db, async () => ({ width: 1, height: 1 }));
    const hashes: string[] = [];
    for (let i = 0; i < 6; i++) hashes.push((await assets.put(file(i))).hash);
    const [image, font, unsaved, version, template, unused] = hashes as [string, ...string[]];

    const saved: Project = { ...createProject({ name: 'Saved' }), assets: ref(image) };
    saved.fonts = [
      { id: newId('font'), family: 'Mine', source: 'user', hash: font, weight: 400, style: 'normal' },
    ] as unknown as Project['fonts'];
    await repo.save(saved);
    await repo.savePending({ ...createProject({ name: 'Unsaved' }), assets: ref(unsaved!) });
    await new SnapshotRepository(db).add({ ...saved, assets: ref(version!) }, { name: 'v1', kind: 'manual' });
    await db.settings.put({ key: 'templates', value: [{ image: { hash: template } }] });

    expect(await deleteUnusedFiles(db, { minAgeMs: 0 })).toEqual({ files: 1 });
    expect((await db.assets.toCollection().primaryKeys()).sort()).toEqual(
      hashes.filter((h) => h !== unused).sort(),
    );
  });

  it('leaves files alone that were stored, or used again, a moment ago', async () => {
    const assets = new AssetService(db, async () => ({ width: 1, height: 1 }));
    const old = await assets.put(file(1));
    const again = await assets.put(file(2));
    const long = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await db.assets.toCollection().modify({ createdAt: long });
    await assets.put(file(2));
    await assets.put(file(3));
    expect(await deleteUnusedFiles(db)).toEqual({ files: 1 });
    expect(await assets.info(old.hash)).toBeUndefined();
    expect(await assets.info(again.hash)).toBeDefined();
    expect(await db.assets.count()).toBe(2);
  });
});

describe('running out of room', () => {
  const full = () => new DOMException('No room', 'QuotaExceededError');

  it('recognises the error however it is wrapped', () => {
    expect(isQuotaError(full())).toBe(true);
    expect(isQuotaError({ name: 'AbortError', inner: full() })).toBe(true);
    expect(isQuotaError(new Error('Failed', { cause: full() }))).toBe(true);
    expect(isQuotaError({ name: 'AbortError', message: 'QuotaExceededError: no room' })).toBe(true);
    expect(isQuotaError(new Error('disk broken'))).toBe(false);
    expect(isQuotaError(undefined)).toBe(false);
  });

  it('tells the app, and still fails the write', async () => {
    const heard = vi.fn();
    const stop = onStorageFull(heard);
    await expect(watchQuota(Promise.reject(full()))).rejects.toThrow('No room');
    await expect(watchQuota(Promise.reject(new Error('other')))).rejects.toThrow('other');
    expect(await watchQuota(Promise.resolve(5))).toBe(5);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    await expect(watchQuota(Promise.reject(full()))).rejects.toThrow();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('repository + store', () => {
  it('saves what the store holds', async () => {
    const store = new DocumentStore(createProject({ name: 'Live' }));
    store.run(renameProject, { name: 'Live edit' });
    store.run(setPageNotes, { pageId: orderedPageIds(store.project)[0]!, notes: 'Hello' });
    await repo.save(store.project);
    const loaded = await repo.load(store.project.id);
    expect(loaded?.project).toEqual(store.project);
  });
});
