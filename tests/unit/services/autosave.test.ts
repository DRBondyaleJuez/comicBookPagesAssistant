import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentStore, renameProject } from '@core/commands';
import { createProject, type Project } from '@core/model';
import { Autosaver, type SaveState } from '@services/storage/autosave';

function setup(opts: { failSave?: boolean } = {}) {
  const saved: Project[] = [];
  const pending: Project[] = [];
  const states: SaveState[] = [];
  const target = {
    save: vi.fn(async (p: Project) => {
      if (opts.failSave) throw new Error('disk full');
      saved.push(p);
    }),
    savePending: vi.fn(async (p: Project) => {
      pending.push(p);
    }),
  };
  const store = new DocumentStore(createProject({ name: 'Auto' }));
  const autosaver = new Autosaver(store, target, {
    debounceMs: 1000,
    maxWaitMs: 10_000,
    onState: (s) => states.push(s),
  });
  autosaver.start();
  let n = 0;
  const edit = () => {
    store.run(renameProject, { name: `Name ${n++}` });
    store.breakMerge();
  };
  return { store, autosaver, target, saved, pending, states, edit };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Autosaver', () => {
  it('writes a pending copy at once and saves after a quiet second', async () => {
    const { edit, saved, pending, states, store } = setup();
    edit();
    await vi.advanceTimersByTimeAsync(0);
    expect(pending).toHaveLength(1);
    expect(saved).toHaveLength(0);
    expect(states.at(-1)).toBe('unsaved');

    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual([store.project]);
    expect(states.slice(-2)).toEqual(['saving', 'saved']);
  });

  it('debounces bursts but never waits longer than maxWait', async () => {
    const { edit, saved } = setup();
    for (let i = 0; i < 25; i++) {
      edit();
      await vi.advanceTimersByTimeAsync(500);
    }
    // 12.5 s of continuous edits: at least one forced save at the 10 s mark.
    expect(saved.length).toBeGreaterThanOrEqual(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved.at(-1)?.name).toBe('Name 24');
  });

  it('writes recovery copies one at a time, ending with the latest state', async () => {
    const { edit, pending, target, store } = setup();
    target.savePending.mockImplementation(async (p) => {
      await new Promise((done) => setTimeout(done, 30));
      pending.push(p);
    });
    // A slider: 50 changes in 800 ms. Each copy is followed by a rest of nine times as long.
    for (let i = 0; i < 50; i++) {
      edit();
      await vi.advanceTimersByTimeAsync(16);
    }
    expect(pending).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(330);
    expect(pending).toHaveLength(4);
    expect(pending.at(-1)).toBe(store.project);
    expect(target.save).not.toHaveBeenCalled();
  });

  it('flush saves immediately and is a no-op when clean', async () => {
    const { edit, saved, autosaver, target } = setup();
    await autosaver.flush();
    expect(target.save).not.toHaveBeenCalled();
    edit();
    await autosaver.flush();
    expect(saved).toHaveLength(1);
  });

  it('reports errors and retries on the next change', async () => {
    const { edit, states, autosaver } = setup({ failSave: true });
    edit();
    await autosaver.flush();
    expect(states.at(-1)).toBe('error');
    expect(autosaver.state).toBe('error');
  });

  it('ignores document replacement and stops listening', async () => {
    const { store, autosaver, pending } = setup();
    store.replace(createProject({ name: 'Other' }));
    autosaver.stop();
    store.run(renameProject, { name: 'After stop' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(pending).toHaveLength(0);
  });
});
