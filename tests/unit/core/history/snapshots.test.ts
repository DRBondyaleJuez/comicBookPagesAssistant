import { describe, expect, it } from 'vitest';
import { EditActivity, snapshotReason, snapshotsToPrune, type SnapshotInfo } from '@core/history';

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const now = Date.parse('2026-12-09T12:00:00Z');
const snap = (id: string, kind: SnapshotInfo['kind'], ageMs: number): SnapshotInfo => ({
  id,
  name: id,
  kind,
  createdAt: new Date(now - ageMs).toISOString(),
});

describe('retention', () => {
  const list = [
    snap('a1', 'auto', 1 * MIN),
    snap('m1', 'manual', 2 * MIN),
    snap('a2', 'auto', 3 * MIN),
    snap('a3', 'auto', 2 * DAY),
    snap('m2', 'manual', 400 * DAY),
    snap('a4', 'auto', 40 * DAY),
  ];

  it('keeps the newest automatic versions and every manual one', () => {
    expect(snapshotsToPrune(list, { maxAuto: 2, maxAgeDays: null }, now).sort()).toEqual(['a3', 'a4']);
  });

  it('drops automatic versions past the age limit', () => {
    expect(snapshotsToPrune(list, { maxAuto: null, maxAgeDays: 30 }, now)).toEqual(['a4']);
    expect(snapshotsToPrune(list, { maxAuto: null, maxAgeDays: null }, now)).toEqual([]);
  });
});

describe('destructive operations', () => {
  it('names a reason for big changes only', () => {
    expect(snapshotReason('layout.applyTemplate')).toMatch(/template/);
    expect(snapshotReason('settings.update')).toMatch(/settings/);
    expect(snapshotReason('script.import')).toMatch(/script/);
    expect(snapshotReason('element.move')).toBeNull();
    expect(snapshotReason(undefined)).toBeNull();
  });
});

describe('edit activity', () => {
  it('counts active editing time and ignores idle pauses', () => {
    const a = new EditActivity({ intervalMs: 10 * MIN, idleMs: 2 * MIN });
    let t = now;
    expect(a.note(t, 'ui').due).toBe(false);
    // Nine minutes of steady edits, a minute apart.
    for (let i = 0; i < 9; i++) a.note((t += MIN), 'ui');
    expect(a.activeMs).toBe(9 * MIN);
    // A long lunch doesn't count.
    expect(a.note((t += 60 * MIN), 'ui').due).toBe(false);
    expect(a.activeMs).toBe(9 * MIN);
    expect(a.note((t += MIN), 'ui').due).toBe(true);
    a.reset();
    expect(a.note((t += MIN), 'ui').due).toBe(false);
  });

  it('notices when an agent starts a session', () => {
    const a = new EditActivity({ agentGapMs: 10 * MIN });
    expect(a.note(now, 'agent').agentSession).toBe(true);
    expect(a.note(now + MIN, 'agent').agentSession).toBe(false);
    expect(a.note(now + 2 * MIN, 'ui').agentSession).toBe(false);
    expect(a.note(now + 30 * MIN, 'agent').agentSession).toBe(true);
  });
});

describe('restoring a version', () => {
  it('replaces the content in one undoable step and keeps the project id', async () => {
    const { DocumentStore, addPage, renameProject, restoreVersion } = await import('@core/commands');
    const { createProject, pageCount } = await import('@core/model');
    const store = new DocumentStore(createProject({ name: 'Story', pagesPerChapter: 2 }));
    const saved = store.project;
    store.run(renameProject, { name: 'Changed' });
    store.run(addPage, { chapterId: saved.chapters[0]!.id });
    expect(pageCount(store.project)).toBe(3);

    const types: (string | undefined)[] = [];
    store.subscribe((e) => types.push(e.commandType));
    store.run(restoreVersion, { project: { ...saved, id: 'prj_otherproject' }, name: 'Draft' });
    expect(types).toEqual(['project.restore']);
    expect(store.project.name).toBe('Story');
    expect(store.project.id).toBe(saved.id);
    expect(pageCount(store.project)).toBe(2);
    expect(store.history.entries.at(-1)?.label).toBe('Restore version “Draft”');

    store.undo();
    expect(pageCount(store.project)).toBe(3);
  });

  it('jumps through the history', async () => {
    const { DocumentStore, addPage } = await import('@core/commands');
    const { createProject, pageCount } = await import('@core/model');
    const store = new DocumentStore(createProject({ name: 'A', pagesPerChapter: 1 }));
    const chapterId = store.project.chapters[0]!.id;
    for (let i = 0; i < 3; i++) store.run(addPage, { chapterId });
    store.jumpTo(1);
    expect(pageCount(store.project)).toBe(2);
    expect(store.history.index).toBe(1);
    store.jumpTo(3);
    expect(pageCount(store.project)).toBe(4);
    store.jumpTo(0);
    expect(pageCount(store.project)).toBe(1);
    store.jumpTo(99);
    expect(pageCount(store.project)).toBe(4);
  });
});
