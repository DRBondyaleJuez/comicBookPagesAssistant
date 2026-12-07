import { describe, expect, it } from 'vitest';
import {
  CommandError,
  DocumentStore,
  addChapter,
  addPage,
  duplicatePages,
  movePages,
  removeChapter,
  removePages,
  reorderChapter,
  setChapterColor,
  setPageStatus,
  setPageTitle,
  updateSettings,
} from '@core/commands';
import {
  ProjectSchema,
  checkIntegrity,
  createProject,
  newId,
  orderedPageIds,
  type Element,
} from '@core/model';

function setup(chapters = 2, pagesPerChapter = 3) {
  const project = createProject({ name: 'Handlers', chapters, pagesPerChapter });
  const store = new DocumentStore(project);
  const valid = () => {
    expect(ProjectSchema.safeParse(store.project).success).toBe(true);
    expect(checkIntegrity(store.project)).toEqual([]);
  };
  return { store, project, valid };
}

/** Every command must undo to exactly the previous document. */
function expectUndoRestores(store: DocumentStore, before: unknown) {
  store.undo();
  expect(store.project).toEqual(before);
}

describe('settings.update', () => {
  it('updates settings and drops the preset id on manual resize', () => {
    const { store, project, valid } = setup();
    store.run(updateSettings, { patch: { width: 200, padding: { top: 10, bottom: 10, left: 8, right: 8 } } });
    expect(store.project.settings.width).toBe(200);
    expect(store.project.settings.presetId).toBeUndefined();
    valid();
    expectUndoRestores(store, project);
  });

  it('rejects padding that leaves no live area', () => {
    const { store } = setup();
    expect(() =>
      store.run(updateSettings, { patch: { padding: { top: 200, bottom: 200, left: 0, right: 0 } } }),
    ).toThrow(/no room/);
  });
});

describe('chapter commands', () => {
  it('adds a chapter with a first page at an index', () => {
    const { store, project, valid } = setup();
    const { chapterId, pageIds } = store.run(addChapter, { title: 'Prologue', index: 0 });
    expect(store.project.chapters[0]?.id).toBe(chapterId);
    expect(pageIds).toHaveLength(1);
    valid();
    expectUndoRestores(store, project);
  });

  it('adds an empty chapter when asked', () => {
    const { store, valid } = setup();
    const { pageIds } = store.run(addChapter, { withPage: false });
    expect(pageIds).toEqual([]);
    valid();
  });

  it('removes a chapter, moving its pages into the previous chapter', () => {
    const { store, project, valid } = setup();
    const [c1, c2] = project.chapters;
    store.run(removeChapter, { chapterId: c2!.id, deletePages: false });
    expect(store.project.chapters).toHaveLength(1);
    expect(store.project.chapters[0]?.pageIds).toEqual([...c1!.pageIds, ...c2!.pageIds]);
    valid();
    expectUndoRestores(store, project);
  });

  it('moves the first chapter’s pages into the next chapter', () => {
    const { store, project } = setup();
    const [c1, c2] = project.chapters;
    store.run(removeChapter, { chapterId: c1!.id, deletePages: false });
    expect(store.project.chapters[0]?.pageIds).toEqual([...c1!.pageIds, ...c2!.pageIds]);
  });

  it('removes a chapter and its pages', () => {
    const { store, project, valid } = setup();
    const c2 = project.chapters[1]!;
    store.run(removeChapter, { chapterId: c2.id, deletePages: true });
    for (const id of c2.pageIds) expect(store.project.pages[id]).toBeUndefined();
    valid();
  });

  it('refuses to remove the last chapter', () => {
    const { store, project } = setup(1, 2);
    expect(() =>
      store.run(removeChapter, { chapterId: project.chapters[0]!.id, deletePages: false }),
    ).toThrow(CommandError);
  });

  it('reorders and recolors chapters', () => {
    const { store, project, valid } = setup(3, 1);
    const ids = project.chapters.map((c) => c.id);
    store.run(reorderChapter, { chapterId: ids[0]!, toIndex: 2 });
    expect(store.project.chapters.map((c) => c.id)).toEqual([ids[1], ids[2], ids[0]]);
    store.run(setChapterColor, { chapterId: ids[1]!, color: '#123456' });
    expect(store.project.chapters[0]?.color).toBe('#123456');
    valid();
  });

  it('reports a missing chapter', () => {
    const { store } = setup();
    expect(() => store.run(setChapterColor, { chapterId: newId('chapter'), color: '#000000' })).toThrow(
      /does not exist/,
    );
  });
});

describe('page commands', () => {
  it('adds pages at an index, optionally with given ids', () => {
    const { store, project, valid } = setup();
    const chapter = project.chapters[0]!;
    const ids = [newId('page'), newId('page')];
    const { pageIds } = store.run(addPage, { chapterId: chapter.id, index: 1, ids });
    expect(pageIds).toEqual(ids);
    expect(store.project.chapters[0]?.pageIds.slice(1, 3)).toEqual(ids);
    valid();
    expectUndoRestores(store, project);
  });

  it('duplicates pages right after their originals with fresh ids', () => {
    const { store, project, valid } = setup(1, 3);
    const [a, b] = project.chapters[0]!.pageIds;
    store.run(setPageTitle, { pageId: a!, title: 'Splash' });
    const { pageIds } = store.run(duplicatePages, { pageIds: [a!, b!] });
    const order = store.project.chapters[0]!.pageIds;
    expect(order).toEqual([a, pageIds[0], b, pageIds[1], project.chapters[0]!.pageIds[2]]);
    const copy = store.project.pages[pageIds[0]!]!;
    expect(copy.title).toBe('Splash (copy)');
    expect(copy.layout.panels[0]?.id).not.toBe(store.project.pages[a!]!.layout.panels[0]?.id);
    valid();
  });

  it('remaps balloon panel references when duplicating', () => {
    const { store, project } = setup(1, 1);
    const pageId = project.chapters[0]!.pageIds[0]!;
    const panelId = project.pages[pageId]!.layout.panels[0]!.id;
    const balloon: Element = {
      id: newId('element'),
      type: 'balloon',
      name: '',
      x: 10,
      y: 10,
      width: 30,
      height: 20,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      zLayer: 'above',
      kind: 'speech',
      text: 'Hi',
      style: {
        fontFamily: 'Comic Neue',
        fontSize: 9,
        fontWeight: 700,
        italic: false,
        allCaps: true,
        color: '#000000',
        align: 'center',
        verticalAlign: 'middle',
        lineHeight: 1.1,
        letterSpacing: 0,
        orientation: 'horizontal',
        outline: { color: '#ffffff', width: 0 },
        shadow: null,
      },
      fill: { type: 'color', color: '#ffffff' },
      stroke: { color: '#000000', width: 0.4, dash: [] },
      padding: 2,
      autoSize: false,
      aspect: 1.6,
      look: { points: 12, depth: 0.5, jitter: 0 },
      shadow: null,
      link: null,
      tails: [],
      containment: 'contain',
      containerPanelId: panelId,
    };
    const withBalloon = structuredClone(project);
    withBalloon.pages[pageId]!.elements.push(balloon);
    store.replace(withBalloon);

    const { pageIds } = store.run(duplicatePages, { pageIds: [pageId] });
    const copy = store.project.pages[pageIds[0]!]!;
    const copied = copy.elements[0];
    expect(copied?.type === 'balloon' && copied.containerPanelId).toBe(copy.layout.panels[0]?.id);
    expect(copied?.id).not.toBe(balloon.id);
  });

  it('removes pages but never the last one', () => {
    const { store, project, valid } = setup(1, 2);
    const [a, b] = project.chapters[0]!.pageIds;
    store.run(removePages, { pageIds: [a!] });
    expect(store.project.pages[a!]).toBeUndefined();
    valid();
    expect(() => store.run(removePages, { pageIds: [b!] })).toThrow(/at least one page/);
  });

  it('moves several pages across chapters, keeping their order', () => {
    const { store, project, valid } = setup(2, 3);
    const [c1, c2] = project.chapters;
    const [a, b, c] = c1!.pageIds;
    const [d, e] = c2!.pageIds;
    store.run(movePages, { pageIds: [c!, a!], chapterId: c2!.id, index: 1 });
    expect(store.project.chapters[0]?.pageIds).toEqual([b]);
    expect(store.project.chapters[1]?.pageIds).toEqual([d, c, a, e, c2!.pageIds[2]]);
    valid();
    expectUndoRestores(store, project);
  });

  it('moves pages within a chapter using indexes counted before removal', () => {
    const { store, project } = setup(1, 4);
    const [a, b, c, d] = project.chapters[0]!.pageIds;
    // Drop page A between C and D (index 3 in the original list).
    store.run(movePages, { pageIds: [a!], chapterId: project.chapters[0]!.id, index: 3 });
    expect(store.project.chapters[0]?.pageIds).toEqual([b, c, a, d]);
  });

  it('sets status on several pages', () => {
    const { store, project } = setup();
    const ids = orderedPageIds(project).slice(0, 2);
    store.run(setPageStatus, { pageIds: ids, status: 'inked' });
    expect(ids.map((id) => store.project.pages[id]?.status)).toEqual(['inked', 'inked']);
  });
});

describe('chapter.duplicate', () => {
  it('copies a chapter and its pages after the original', async () => {
    const { duplicateChapter } = await import('@core/commands');
    const { store, project, valid } = setup(2, 2);
    const c1 = project.chapters[0]!;
    const { chapterId, pageIds } = store.run(duplicateChapter, { chapterId: c1.id });
    expect(store.project.chapters[1]?.id).toBe(chapterId);
    expect(store.project.chapters[1]?.title).toBe('Chapter 1 (copy)');
    expect(pageIds).toHaveLength(2);
    expect(pageIds).not.toContain(c1.pageIds[0]);
    valid();
    expectUndoRestores(store, project);
  });
});
