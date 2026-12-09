import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProject, type AssetId } from '@core/model';
import { CbpmDatabase, ProjectRepository, SnapshotRepository } from '@services/storage';

let db: CbpmDatabase;
let snapshots: SnapshotRepository;

beforeEach(() => {
  db = new CbpmDatabase(`test-${Math.random()}`);
  snapshots = new SnapshotRepository(db);
});

afterEach(async () => {
  await db.delete();
});

describe('SnapshotRepository', () => {
  it('saves, lists, renames and deletes versions', async () => {
    const project = createProject({ name: 'Story', pagesPerChapter: 3 });
    const a = await snapshots.add(project, {
      name: 'First draft',
      kind: 'manual',
      now: new Date(Date.now() - 1000),
    });
    await snapshots.add(project, { name: 'Auto', kind: 'auto', reason: 'Because' });
    await snapshots.add(createProject({ name: 'Other' }), { name: 'Elsewhere', kind: 'manual' });

    const list = await snapshots.list(project.id);
    expect(list.map((v) => v.name)).toEqual(['Auto', 'First draft']);
    expect(list[1]).toMatchObject({ pageCount: 3, kind: 'manual', reason: null });
    expect(list[1]?.cover).toBeDefined();
    expect('project' in list[1]!).toBe(false);

    expect((await snapshots.get(a.id))?.project).toEqual(project);
    await snapshots.rename(a.id, 'Renamed');
    expect((await snapshots.get(a.id))?.name).toBe('Renamed');
    await snapshots.delete(a.id);
    expect(await snapshots.list(project.id)).toHaveLength(1);
  });

  it('prunes automatic versions by the saved retention policy', async () => {
    const project = createProject({ name: 'Busy' });
    await snapshots.setRetention({ maxAuto: 2, maxAgeDays: 30 });
    await snapshots.add(project, { name: 'Keep me', kind: 'manual', now: new Date('2020-01-01') });
    await snapshots.add(project, { name: 'Too old', kind: 'auto', now: new Date('2020-01-02') });
    for (let i = 1; i <= 4; i++) {
      await snapshots.add(project, {
        name: `Auto ${i}`,
        kind: 'auto',
        now: new Date(Date.now() - (5 - i) * 1000),
      });
    }
    expect((await snapshots.list(project.id)).map((v) => v.name)).toEqual(['Auto 4', 'Auto 3', 'Keep me']);
  });

  it('keeps images versions use, and goes and comes back with the project', async () => {
    const repo = new ProjectRepository(db);
    const project = createProject({ name: 'Pictures' });
    await repo.save(project);
    const old = {
      ...project,
      assets: {
        ['ast_old' as AssetId]: {
          id: 'ast_old' as AssetId,
          hash: 'a'.repeat(64),
          name: 'old.png',
          mime: 'image/png',
          bytes: 1,
          width: 1,
          height: 1,
          hasAlpha: false,
          createdAt: project.createdAt,
        },
      },
    };
    await snapshots.add(old, { name: 'With image', kind: 'manual' });
    expect(await repo.referencedAssetHashes()).toContain('a'.repeat(64));

    const deleted = await repo.delete(project.id);
    expect(await snapshots.list(project.id)).toHaveLength(0);
    await repo.restore(deleted!);
    expect(await snapshots.list(project.id)).toHaveLength(1);
  });
});
