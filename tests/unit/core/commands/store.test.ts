import { describe, expect, it, vi } from 'vitest';
import {
  CommandError,
  DocumentStore,
  addChapter,
  addPage,
  listCommandTypes,
  renameChapter,
  renameProject,
  setPageNotes,
} from '@core/commands';
import { createProject, orderedPageIds, type Project } from '@core/model';

function setup(clockStart = 1_000_000) {
  let now = clockStart;
  const project = createProject({ name: 'Store test', chapters: 2, pagesPerChapter: 2 });
  const store = new DocumentStore(project, { clock: () => now, mergeWindowMs: 500 });
  return { store, project, tick: (ms: number) => (now += ms) };
}

describe('DocumentStore', () => {
  it('registers every roadmap command', () => {
    expect(listCommandTypes()).toEqual(
      expect.arrayContaining([
        'project.rename',
        'settings.update',
        'chapter.add',
        'chapter.rename',
        'chapter.remove',
        'chapter.reorder',
        'chapter.setColor',
        'page.add',
        'page.duplicate',
        'page.remove',
        'page.move',
        'page.setTitle',
        'page.setNotes',
      ]),
    );
  });

  it('applies commands immutably and stamps updatedAt', () => {
    const { store, project } = setup();
    store.dispatch({ type: 'project.rename', payload: { name: 'Renamed' } });
    expect(store.project.name).toBe('Renamed');
    expect(project.name).toBe('Store test');
    expect(store.project.updatedAt).toBe(new Date(1_000_000).toISOString());
    expect(Object.isFrozen(store.project)).toBe(true);
  });

  it('undoes and redoes back to identical documents', () => {
    const { store, project } = setup();
    const chapterId = project.chapters[0]!.id;
    store.run(renameChapter, { chapterId, title: 'Origins' });
    store.run(addPage, { chapterId, count: 3 });
    const after = store.project;

    expect(store.undo()).toBe(true);
    expect(store.undo()).toBe(true);
    expect(store.project).toEqual(project);
    expect(store.undo()).toBe(false);

    store.redo();
    store.redo();
    expect(store.project).toEqual(after);
    expect(store.redo()).toBe(false);
  });

  it('clears redo after a new change', () => {
    const { store } = setup();
    store.run(renameProject, { name: 'A' });
    store.undo();
    expect(store.canRedo).toBe(true);
    store.run(renameProject, { name: 'B' });
    expect(store.canRedo).toBe(false);
  });

  it('rejects invalid payloads and unknown commands without changing anything', () => {
    const { store, project } = setup();
    expect(() => store.dispatch({ type: 'project.rename', payload: { name: '' } })).toThrow(CommandError);
    expect(() => store.dispatch({ type: 'nope', payload: {} })).toThrow(/Unknown command/);
    expect(store.project).toBe(store.project);
    expect(store.project).toEqual(project);
    expect(store.canUndo).toBe(false);
  });

  it('ignores commands that change nothing', () => {
    const { store, project } = setup();
    store.run(renameProject, { name: project.name });
    expect(store.canUndo).toBe(false);
  });

  it('merges consecutive commands with the same merge key inside the window', () => {
    const { store, project, tick } = setup();
    const pageId = orderedPageIds(project)[0]!;
    for (const notes of ['H', 'He', 'Hel', 'Hell', 'Hello']) {
      store.run(setPageNotes, { pageId, notes });
      tick(100);
    }
    expect(store.history.entries).toHaveLength(1);
    store.undo();
    expect(store.project.pages[pageId]!.notes).toBe('');
  });

  it('does not merge after the window or across keys', () => {
    const { store, project, tick } = setup();
    const [p1, p2] = orderedPageIds(project);
    store.run(setPageNotes, { pageId: p1!, notes: 'a' });
    tick(600);
    store.run(setPageNotes, { pageId: p1!, notes: 'ab' });
    store.run(setPageNotes, { pageId: p2!, notes: 'x' });
    expect(store.history.entries).toHaveLength(3);
    store.breakMerge();
    store.run(setPageNotes, { pageId: p2!, notes: 'xy' });
    expect(store.history.entries).toHaveLength(4);
  });

  it('groups a transaction into one undo step and rolls back on error', () => {
    const { store, project } = setup();
    const result = store.transaction('Set up act two', (tx) => {
      const { chapterId } = tx.run(addChapter, { title: 'Act two' });
      tx.run(addPage, { chapterId, count: 2 });
      return chapterId;
    });
    expect(store.project.chapters.at(-1)?.id).toBe(result);
    expect(store.project.chapters.at(-1)?.pageIds).toHaveLength(3);
    expect(store.history.entries).toHaveLength(1);
    expect(store.history.entries[0]?.label).toBe('Set up act two');

    const before = store.project;
    expect(() =>
      store.transaction('Broken', (tx) => {
        tx.run(renameProject, { name: 'Half done' });
        tx.run(renameProject, { name: '' });
      }),
    ).toThrow(CommandError);
    expect(store.project).toBe(before);

    store.undo();
    expect(store.project).toEqual(project);
  });

  it('emits change events with source and affected parts', () => {
    const { store, project } = setup();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const pageId = orderedPageIds(project)[1]!;
    store.run(setPageNotes, { pageId, notes: 'Hi' }, { source: 'agent' });

    const event = listener.mock.calls[0]?.[0];
    expect(event.origin).toBe('dispatch');
    expect(event.source).toBe('agent');
    expect(event.label).toBe('Edit page notes');
    expect(event.affected.pages).toEqual([pageId]);
    expect(event.affected.chapters).toBe(false);

    store.undo();
    expect(listener.mock.calls[1]?.[0].origin).toBe('undo');
    unsubscribe();
    store.redo();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('tells every listener even when one of them fails', () => {
    const { store } = setup();
    store.subscribe(() => {
      throw new Error('broken view');
    });
    const autosave = vi.fn();
    store.subscribe(autosave);
    expect(() => store.run(renameProject, { name: 'Kept' })).toThrow('broken view');
    expect(store.project.name).toBe('Kept');
    expect(autosave).toHaveBeenCalledTimes(1);
  });

  it('caps history length', () => {
    const project = createProject({ name: 'Cap' });
    const store = new DocumentStore(project, { historyLimit: 3 });
    for (let i = 0; i < 5; i++) {
      store.run(renameProject, { name: `Name ${i}` });
      store.breakMerge();
    }
    expect(store.history.entries).toHaveLength(3);
    while (store.undo());
    expect(store.project.name).toBe('Name 1');
  });

  it('replace() swaps the document and clears history', () => {
    const { store } = setup();
    store.run(renameProject, { name: 'Changed' });
    const other: Project = createProject({ name: 'Other' });
    store.replace(other);
    expect(store.project).toEqual(other);
    expect(store.canUndo).toBe(false);
  });
});
