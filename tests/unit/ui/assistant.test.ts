import { describe, expect, it } from 'vitest';
import { createApi } from '@core/api';
import { ASSISTANT_METHODS, assistantState, type AssistantMethod } from '@core/bridge';
import { DocumentStore } from '@core/commands';
import { createProject, type PageId } from '@core/model';
import { describeActivity, describeChange } from '@ui/assistant/describe';

function setup() {
  const store = new DocumentStore(createProject({ name: 'Harbour', pagesPerChapter: 3 }));
  const api = createApi({ source: 'assistant', store: () => store });
  const pageId = store.project.chapters[0]!.pageIds[0] as PageId;
  /** Runs a method and returns its line in the chat. */
  const line = async (method: AssistantMethod, input: object) => {
    const before = store.project;
    const result = await api.call(method, input);
    return { text: describeChange(method, input, before, store.project), result: result as never };
  };
  const panels = () =>
    (assistantState(store.project, { pageId, panelIds: [], dividerIds: [], elementIds: [] }).page?.panels ??
      []) as { id: string; number: number }[];
  return { store, pageId, line, panels };
}

describe('lines for the assistant’s changes', () => {
  it('names panels by their number on the page', async () => {
    const { line, panels, pageId } = setup();
    const text = async (method: AssistantMethod, input: object) => (await line(method, input)).text;
    expect(await text('splitPanel', { panelId: panels()[0]!.id, ratio: 0.4 })).toBe('Split panel 1 at 40%');
    const second = panels()[1]!.id;
    expect(await text('splitPanel', { panelId: second, direction: 'vertical', ratios: [1, 2, 1] })).toBe(
      'Split panel 2 into 3',
    );
    expect(await text('updatePanels', { panelIds: [panels()[2]!.id], notes: 'A door' })).toBe(
      'Described panel 3',
    );
    expect(
      await text('setFill', {
        targets: [panels()[0]!.id, panels()[1]!.id],
        fill: { type: 'color', color: '#ffffff' },
      }),
    ).toBe('Filled panels 1, 2');
    // Merged panels are gone afterwards, so their numbers come from before.
    expect(await text('mergePanels', { panelIds: [panels()[2]!.id, panels()[1]!.id] })).toBe(
      'Merged panels 2, 3',
    );
    expect(await text('setGutter', { pageId, gutter: 3 })).toBe('Set the gutter to 3 mm');
    expect(await text('applyTemplate', { pageIds: [pageId], template: 'grid-2x2' })).toMatch(
      /^Laid out page 1 with “.+”$/,
    );
    expect(await text('applyPageSpec', { pageId, spec: { rows: [{ panels: [{}, {}] }] } })).toBe(
      'Made page 1 with 2 panels',
    );
  });

  it('quotes lettering and shortens it', async () => {
    const { line, panels, store, pageId } = setup();
    const panelId = panels()[0]!.id;
    const { text, result } = await line('addBalloon', { panelId, text: 'Who is\nthere?' });
    expect(text).toBe('Added the balloon “Who is there?”');
    const { elementId } = result as { elementId: string };
    expect((await line('updateElement', { elementId, text: 'word '.repeat(20) })).text).toBe(
      'Edited “word word word word word word word word…”',
    );
    expect((await line('removeElements', { elementIds: [elementId] })).text).toMatch(/^Deleted “word/);
    expect((await line('addPages', { count: 2 })).text).toBe('Added 2 pages');
    expect((await line('removePages', { pageIds: [store.project.chapters[0]!.pageIds[1]!] })).text).toBe(
      'Deleted page 2',
    );
    expect((await line('setPageNotes', { pageId, notes: 'Dusk' })).text).toBe('Wrote the notes of page 1');
  });

  it('has a line for every method that changes the comic', () => {
    const { store } = setup();
    const ids = {
      pageId: store.project.chapters[0]!.pageIds[0],
      pageIds: store.project.chapters[0]!.pageIds,
    };
    for (const method of ASSISTANT_METHODS) {
      if (describeActivity(method) !== 'Changing the comic…') continue;
      expect(describeChange(method, ids, store.project, store.project), method).not.toBe('Changed the comic');
    }
  });
});

describe('what the assistant is told', () => {
  it('describes the page on screen and the selection', async () => {
    const { store, pageId, line, panels } = setup();
    await line('setPageNotes', { pageId, title: 'Arrival', notes: 'n'.repeat(5000) });
    const { result } = await line('addBalloon', { panelId: panels()[0]!.id, text: 'Hi' });
    const { elementId } = result as { elementId: string };
    const state = assistantState(store.project, {
      pageId,
      panelIds: [],
      dividerIds: [],
      elementIds: [elementId as never],
    });
    expect(state).toMatchObject({
      comic: 'Harbour',
      pages: 3,
      page: { id: pageId, number: 1, title: 'Arrival', panels: [{ number: 1, lettering: [{ text: 'Hi' }] }] },
      selection: { elements: [{ id: elementId, type: 'balloon', text: 'Hi' }] },
    });
    expect(state.page!.notes!.length).toBe(2001);
    expect(state.page!.panels[0]).not.toHaveProperty('polygon');
    expect(
      assistantState(store.project, { pageId: null, panelIds: [], dividerIds: [], elementIds: [] }).page,
    ).toBeNull();
  });
});
