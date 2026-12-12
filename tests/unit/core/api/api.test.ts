import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, METHODS, METHOD_NAMES, apiSchema, createApi, documentSchema, type Api } from '@core/api';
import { DocumentStore, setPageNotes } from '@core/commands';
import { polygonContains } from '@core/geometry/vec';
import { checkIntegrity, createProject, loadProject, type PageId } from '@core/model';
import { computePanels } from '@core/layout';

const HASH = 'a'.repeat(64);

function setup(images = true) {
  let store: DocumentStore | null = new DocumentStore(createProject({ name: 'Test', pagesPerChapter: 2 }));
  const api = createApi({
    source: 'api',
    store: () => store,
    ...(images && {
      storeImage: (source: string, name?: string) =>
        source === 'bad'
          ? Promise.reject(new Error('404'))
          : Promise.resolve({
              hash: source === 'other' ? 'b'.repeat(64) : HASH,
              name: name ?? 'city',
              mime: 'image/png',
              bytes: 1000,
              width: 800,
              height: 400,
              hasAlpha: false,
            }),
    }),
  });
  return { api, store: () => store!, close: () => (store = null) };
}

describe('automation API', () => {
  let api: Api;
  let store: () => DocumentStore;
  let pageId: PageId;
  const firstPanel = async () => (await api.describeLayout({ pageId })).panels[0]!.id;
  const fails = (p: Promise<unknown>) =>
    p.then(
      () => {
        throw new Error('expected an error');
      },
      (e: unknown) => e as ApiError,
    );

  beforeEach(async () => {
    ({ api, store } = setup());
    pageId = (await api.getProject()).chapters[0]!.pages[0]!.id;
  });

  it('describes the project, a page and its layout', async () => {
    const project = await api.getProject();
    expect(project.chapters[0]!.pages).toHaveLength(2);
    const layout = await api.describeLayout({ pageId });
    expect(layout.panels).toHaveLength(1);
    expect(layout.panels[0]!.bounds).toEqual(layout.liveArea);
    const page = await api.getPage({ pageId });
    expect(page).toMatchObject({ number: 1, elements: [] });
    const full = await api.getPage({ pageId, detail: 'full' });
    expect(full).toHaveProperty('layout.edges');
  });

  it('records a call as one undo step from its source', async () => {
    await api.addPages({ count: 3, template: 'grid-2x2' });
    const { entries } = store().history;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ source: 'api', label: 'Add 3 pages' });
    store().undo();
    expect(Object.keys(store().project.pages)).toHaveLength(2);
  });

  it('splits by ratio, into parts and at an angle', async () => {
    const r = await api.splitPanel({ panelId: await firstPanel(), direction: 'horizontal', ratio: 0.25 });
    expect(r.created).toHaveLength(1);
    const [top, bottom] = r.panels;
    expect(top!.bounds.height / (top!.bounds.height + bottom!.bounds.height)).toBeCloseTo(0.25, 1);
    const cols = await api.splitPanel({ panelId: top!.id, direction: 'vertical', ratios: [1, 2, 1] });
    expect(cols.panels).toHaveLength(4);
    expect(cols.panels[1]!.bounds.width).toBeGreaterThan(cols.panels[0]!.bounds.width * 1.8);
    const slanted = await api.splitPanel({ panelId: bottom!.id, angle: 20 });
    expect(slanted.panels).toHaveLength(5);
    const polygon = (await api.describeLayout({ pageId })).panels.at(-1)!.polygon;
    expect(new Set(polygon.map((p) => p.y)).size).toBeGreaterThan(2);
  });

  it('draws, moves, merges and removes dividers', async () => {
    const { liveArea: a } = await api.describeLayout({ pageId });
    const y = a.y + a.height / 2;
    const d = await api.addDivider({
      pageId,
      points: [
        { x: a.x, y },
        { x: a.x + a.width, y: y + 20 },
      ],
    });
    expect(d.panels).toHaveLength(2);
    const before = d.panels[0]!.bounds.height;
    const { dividers } = await api.describeLayout({ pageId });
    const moved = await api.moveNode({ nodeId: dividers[0]!.from.nodeId, x: a.x, y: y + 30 });
    expect(moved.panels[0]!.bounds.height).toBeGreaterThan(before);
    const merged = await api.mergePanels({ panelIds: moved.panels.map((p) => p.id) });
    expect(merged.panels).toHaveLength(1);
  });

  it('waits for the fonts before it measures lettering', async () => {
    const order: string[] = [];
    const slow = createApi({
      source: 'api',
      store,
      fontsReady: () =>
        new Promise((done) =>
          setTimeout(() => {
            order.push(`fonts, ${store().history.entries.length} changes`);
            done();
          }, 5),
        ),
    });
    await slow.addBalloon({ pageId, text: 'Hi', x: 50, y: 50 });
    await slow.batch([{ method: 'addText', input: { pageId, text: 'Ho', x: 50, y: 90 } }]);
    expect(order).toEqual(['fonts, 0 changes', 'fonts, 1 changes']);
  });

  it('places balloons inside their panel, one after another', async () => {
    const { panels } = await api.splitPanel({ panelId: await firstPanel(), angle: 25 });
    const panelId = panels[0]!.id;
    const a = await api.addBalloon({ panelId, text: 'Hello there', speaker: 'ANA' });
    const b = await api.addBalloon({ panelId, text: 'And a good day to you', kind: 'shout' });
    const { polygon } = computePanels(store().project.pages[pageId]!.layout, store().project.settings).find(
      (p) => p.id === panelId,
    )!;
    for (const { element: e } of [a, b]) {
      expect(e.panelId).toBe(panelId);
      expect(polygonContains(polygon, { x: e.x, y: e.y })).toBe(true);
      expect(polygonContains(polygon, { x: e.x + e.width, y: e.y + e.height })).toBe(true);
    }
    expect(
      b.element.y >= a.element.y + a.element.height || b.element.x >= a.element.x + a.element.width,
    ).toBe(true);
    const lettering = (await api.describeLayout({ pageId })).panels[0]!.lettering;
    expect(lettering.map((l) => l.id)).toEqual([a.elementId, b.elementId]);
    const found = await api.findElements({ text: 'good DAY' });
    expect(found).toMatchObject({ total: 1, elements: [{ id: b.elementId, page: 1 }] });
  });

  it('points a tail, edits a balloon and refuses tails on captions', async () => {
    const panelId = await firstPanel();
    const { elementId } = await api.addBalloon({ panelId, text: 'Hi', tailTarget: { x: 50, y: 60 } });
    const r = await api.updateElement({
      elementId,
      text: 'Bye',
      kind: 'whisper',
      tailTarget: { x: 40, y: 70 },
    });
    expect(r.element).toMatchObject({ text: 'Bye', kind: 'whisper', tailTips: [{ x: 40, y: 70 }] });
    const e = await fails(
      api.addBalloon({ panelId, text: 'Later…', kind: 'caption', tailTarget: { x: 1, y: 1 } }),
    );
    expect(e.code).toBe('no-tails');
  });

  it('adds text, sound effects, shapes and groups', async () => {
    const panelId = await firstPanel();
    const t = await api.addText({
      panelId,
      text: 'A long line of text '.repeat(12).trim(),
      position: 'center',
    });
    expect(t.element.height).toBeGreaterThan(5);
    const s = await api.addSfx({ panelId, text: 'KRAKOOOOM!', color: '#ff0000', rotation: -12 });
    expect(s.element).toMatchObject({ type: 'sfx', fill: '#ff0000', rotation: -12 });
    const shape = await api.addShape({ pageId, shape: 'star', x: 10, y: 10, width: 30, height: 30 });
    const { groupId } = await api.groupElements({ elementIds: [s.elementId, shape.elementId] });
    const page = await api.getPage({ pageId });
    expect('elements' in page && page.elements.find((e) => e.id === groupId)).toMatchObject({
      children: [s.elementId, shape.elementId],
    });
    await api.ungroupElements({ groupIds: [groupId] });
    expect((await api.removeElements({ elementIds: [s.elementId] })).removed).toBe(1);
  });

  it('brings an image in once and frames it', async () => {
    const panelId = await firstPanel();
    const r = await api.setPanelImage({ panelId, image: 'https://example.com/city.png', fit: 'contain' });
    expect(store().history.entries).toHaveLength(1);
    const again = await api.addAsset({ image: 'data:image/png;base64,AAAA', name: 'Again' });
    expect(again.assetId).toBe(r.assetId);
    expect(await api.listAssets()).toMatchObject([{ name: 'city', uses: 1 }]);
    const framed = await api.setImageFill({ target: panelId, rotation: 10, offsetX: 0.1 });
    expect(framed.image).toMatchObject({ rotation: 10, offsetX: 0.1 });
    expect(framed.image.scale).toBeLessThan(1);
    const adj = await api.addAdjustment({ target: panelId, type: 'grayscale' });
    expect(adj.adjustments).toHaveLength(1);
    await api.setPanelImage({ panelId, image: null });
    expect((await fails(api.setImageFill({ target: panelId, scale: 2 }))).code).toBe('no-image');
    // A whole page can hold one too.
    await api.setImageFill({ target: pageId, image: r.assetId! });
    expect(await api.getPage({ pageId })).toMatchObject({ background: 'image “city”' });
  });

  it('writes notes, tags and settings', async () => {
    await api.setPageNotes({ pageId, title: 'Opening', notes: '# Rain' });
    expect(store().history.entries).toHaveLength(1);
    await api.setPageTags({ pageId, characters: ['Ana'] });
    await api.updateSettings({ readingDirection: 'rtl' });
    expect(await api.getPage({ pageId })).toMatchObject({
      title: 'Opening',
      notes: '# Rain',
      tags: { characters: ['Ana'], locations: [] },
    });
    expect((await api.getSettings()).readingDirection).toBe('rtl');
  });

  it('reports errors with a code and a hint, and changes nothing', async () => {
    expect(await fails(api.call('nope'))).toMatchObject({ code: 'unknown-method' });
    const bad = await fails(api.call('splitPanel', { panelId: 'x', direction: 'sideways' }));
    expect(bad.code).toBe('invalid-input');
    expect(bad.message).toContain('direction');
    expect(bad.hint).toContain('splitPanel');
    expect(bad.toJSON()).toEqual({ code: bad.code, message: bad.message, hint: bad.hint });
    expect((await fails(api.applyTemplate({ pageIds: [pageId], template: 'zzz' }))).code).toBe('not-found');
    expect((await fails(api.addAsset({ image: 'bad' }))).code).toBe('bad-image');
    expect((await fails(api.renderPagePreview({ pageId }))).code).toBe('unavailable');
    expect((await fails(api.getSelection())).code).toBe('unavailable');
    // Extra fields are refused rather than ignored.
    expect((await fails(api.call('getPage', { pageId, detial: 'full' }))).code).toBe('invalid-input');
    expect(store().history.entries).toHaveLength(0);
    const closed = setup();
    closed.close();
    expect((await fails(closed.api.getProject())).code).toBe('no-project');
  });

  it('runs a batch as one step, passing results on', async () => {
    const results = await api.batch(
      [
        { method: 'addPages', input: { template: 'grid-2x2' }, as: 'page' },
        { method: 'addBalloon', input: { panelId: '$page.pages.0.panelIds.1', text: 'Costs $5' }, as: 'b' },
        { method: 'setPageNotes', input: { pageId: '$page.pages.0.pageId', notes: 'Cost: $5' } },
      ],
      'Build page',
    );
    expect(results).toHaveLength(3);
    expect(store().history.entries).toMatchObject([{ label: 'Build page' }]);
    const added = store().project.pages[store().project.chapters[0]!.pageIds[2]!]!;
    expect(added.elements).toHaveLength(1);
    expect(added.notes).toBe('Cost: $5');

    const e = await fails(
      api.batch([
        { method: 'addPages' },
        { method: 'setPageNotes', input: { pageId: 'pg_missing00000', notes: 'x' } },
      ]),
    );
    expect(e.message).toContain('Step 2 (setPageNotes)');
    expect(store().history.entries).toHaveLength(1);
    expect((await fails(api.batch([{ method: 'getProject' }]))).code).toBe('not-an-action');
  });

  it('undoes and redoes by name', async () => {
    await api.addPages({ count: 2 });
    expect(await api.undo({ steps: 5 })).toEqual({ undone: ['Add 2 pages'] });
    expect(await api.redo()).toEqual({ redone: ['Add 2 pages'] });
    // Somebody else's step stays when undoing only one's own.
    store().run(setPageNotes, { pageId, notes: 'Mine' });
    await api.setPageNotes({ pageId, notes: 'Theirs' });
    expect(await api.undo({ steps: 9, onlyMine: true })).toEqual({
      undone: ['Edit page notes'],
      stoppedAt: 'Edit page notes',
    });
    expect(store().project.pages[pageId]!.notes).toBe('Mine');
  });

  it('reaches every command through runCommand', async () => {
    const { types } = (await api.describeCommand()) as { types: string[] };
    expect(types).toContain('page.setNotes');
    const { payload } = (await api.describeCommand({ type: 'page.setNotes' })) as { payload: object };
    expect(payload).toHaveProperty('properties.notes');
    await api.runCommand({ type: 'page.setNotes', payload: { pageId, notes: 'Hi' } });
    expect(store().project.pages[pageId]!.notes).toBe('Hi');
  });

  it('keeps the document valid through a long session', async () => {
    const { pages } = await api.addPages({ count: 2, template: 'grid-2x3' });
    for (const p of pages) {
      for (const panelId of p.panelIds) {
        await api.addBalloon({ panelId, text: 'One two three' });
        await api.setPanelImage({ panelId, image: 'x' });
      }
      await api.applyTemplate({ pageIds: [p.pageId], template: 'grid-2x2' });
    }
    const project = loadProject(JSON.parse(JSON.stringify(store().project)));
    expect(checkIntegrity(project)).toEqual([]);
  });
});

describe('API schema', () => {
  it('describes every method with a JSON Schema', () => {
    const { methods } = apiSchema();
    expect(methods.map((m) => m.name)).toEqual(METHOD_NAMES);
    for (const m of methods) {
      expect(m.input).toMatchObject({ type: 'object' });
      expect(m.summary.endsWith('.')).toBe(true);
      expect(METHODS[m.name].returns.length).toBeGreaterThan(5);
    }
    expect(documentSchema()).toHaveProperty('properties.pages');
  });
});
