import { describe, expect, it } from 'vitest';
import {
  balloonForModifier,
  countWords,
  findInProject,
  pageReading,
  pageWords,
  parseScript,
  planScript,
  replaceIn,
  templateForPanels,
  wordWarnings,
} from '@core/lettering';
import {
  CommandError,
  DocumentStore,
  addElements,
  duplicatePages,
  importScript,
  replaceMatch,
  replaceText,
  setReadingOrder,
  setWordLimits,
  splitPanel,
} from '@core/commands';
import { boundingBox } from '@core/geometry';
import { computePanels } from '@core/layout';
import {
  CURRENT_SCHEMA_VERSION,
  createBalloonElement,
  createProject,
  createSfxElement,
  createTextElement,
  liveArea,
  loadProject,
  orderedPageIds,
  type BalloonElement,
  type PageId,
  type ProjectSettings,
} from '@core/model';

function setup(direction: ProjectSettings['readingDirection'] = 'ltr') {
  const project = createProject({ name: 'Letters' });
  project.settings.readingDirection = direction;
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(store.project)[0]!;
  const page = () => store.project.pages[pageId]!;
  return { store, pageId, page };
}

/** Splits the page into a 2 × 2 grid; returns panels as [top-left, top-right, bottom-left, bottom-right]. */
function grid(store: DocumentStore, pageId: PageId) {
  const live = liveArea(store.project.settings);
  const mid = { x: live.x + live.width / 2, y: live.y + live.height / 2 };
  store.run(splitPanel, { pageId, through: mid, direction: { x: 1, y: 0 } });
  const shapes = () => computePanels(store.project.pages[pageId]!.layout, store.project.settings);
  for (const s of shapes()) {
    const b = boundingBox(s.polygon);
    store.run(splitPanel, {
      pageId,
      through: { x: b.x + b.width / 2, y: b.y + b.height / 2 },
      direction: { x: 0, y: 1 },
    });
  }
  return shapes()
    .map((s) => ({ id: s.id, box: boundingBox(s.polygon) }))
    .sort((a, b) => Math.round(a.box.y - b.box.y) || a.box.x - b.box.x);
}

const balloon = (x: number, y: number, text = 'Hi') =>
  createBalloonElement({ x, y, width: 16, height: 8 }, text, 'speech', { autoSize: false });

describe('word counts', () => {
  it('counts words, keeping contractions and hyphenated words whole', () => {
    expect(countWords('')).toBe(0);
    expect(countWords("I don't know — it's a well-known trick!")).toBe(7);
    expect(countWords('...!!')).toBe(0);
    expect(countWords('Él dijo: ¡hola, señor!')).toBe(4);
  });

  it('totals words per balloon, panel and page and flags what goes over', () => {
    const { store, pageId, page } = setup();
    const [tl] = grid(store, pageId);
    const long = balloon(tl!.box.x + 4, tl!.box.y + 4, Array.from({ length: 30 }, () => 'word').join(' '));
    const short = balloon(tl!.box.x + 4, tl!.box.y + 20, 'Two words');
    store.run(addElements, { pageId, elements: [long, short] });
    const words = pageWords(page(), store.project.settings, store.project.wordLimits);
    expect(words.total).toBe(32);
    expect(words.items.get(short.id)).toBe(2);
    expect(words.panels.get(tl!.id)).toBe(32);
    expect(words.overBalloons).toEqual([long.id]);
    expect(words.overPage).toBe(false);
    expect(wordWarnings(store.project).has(pageId)).toBe(true);
    store.run(setWordLimits, { balloon: 40, page: 20 });
    const after = pageWords(page(), store.project.settings, store.project.wordLimits);
    expect(after.overBalloons).toEqual([]);
    expect(after.overPage).toBe(true);
  });
});

describe('reading order', () => {
  it('reads panels in rows, left to right or right to left', () => {
    const ltr = setup('ltr');
    const cells = grid(ltr.store, ltr.pageId);
    expect(pageReading(ltr.page(), ltr.store.project.settings).panels.map((p) => p.id)).toEqual(
      cells.map((c) => c.id),
    );
    const rtl = setup('rtl');
    const [a, b, c, d] = grid(rtl.store, rtl.pageId);
    expect(pageReading(rtl.page(), rtl.store.project.settings).panels.map((p) => p.id)).toEqual([
      b!.id,
      a!.id,
      d!.id,
      c!.id,
    ]);
  });

  it('numbers balloons panel by panel, and follows a hand-made order', () => {
    const { store, pageId, page } = setup();
    const [tl, tr, bl] = grid(store, pageId);
    const late = balloon(tr!.box.x + 4, tr!.box.y + 4);
    const first = balloon(tl!.box.x + 20, tl!.box.y + 4);
    const second = balloon(tl!.box.x + 2, tl!.box.y + 30);
    const third = balloon(bl!.box.x + 4, bl!.box.y + 4);
    const loose = createTextElement({ x: -50, y: -50, width: 10, height: 5 }, 'Off the page');
    store.run(addElements, { pageId, elements: [late, third, second, loose, first] });
    const reading = pageReading(page(), store.project.settings);
    expect(reading.lettering).toEqual([first.id, second.id, late.id, third.id, loose.id]);
    expect(reading.panels[0]!.lettering).toEqual([first.id, second.id]);
    expect(reading.panelOf.has(loose.id)).toBe(false);

    store.run(setReadingOrder, { pageId, panels: [bl!.id], lettering: [third.id, late.id, 'el_gone'] });
    const manual = pageReading(page(), store.project.settings);
    expect(manual.panels[0]!.id).toBe(bl!.id);
    expect(manual.lettering.slice(0, 2)).toEqual([third.id, late.id]);
    expect(page().readingOrder.lettering).toEqual([third.id, late.id]);
    store.run(setReadingOrder, { pageId, panels: [], lettering: [] });
    expect(pageReading(page(), store.project.settings).lettering).toEqual(reading.lettering);
  });

  it('keeps the hand-made order when a page is duplicated', () => {
    const { store, pageId, page } = setup();
    const [tl, tr] = grid(store, pageId);
    const a = balloon(tl!.box.x + 4, tl!.box.y + 4);
    const b = balloon(tr!.box.x + 4, tr!.box.y + 4);
    store.run(addElements, { pageId, elements: [a, b] });
    store.run(setReadingOrder, { pageId, lettering: [b.id, a.id] });
    const { pageIds } = store.run(duplicatePages, { pageIds: [pageId] });
    const copy = store.project.pages[pageIds[0]!]!;
    const order = pageReading(copy, store.project.settings).lettering;
    expect(order).toHaveLength(2);
    expect(copy.readingOrder.lettering).toEqual(order);
    expect(order[0]).not.toBe(b.id);
    const texts = copy.elements as BalloonElement[];
    expect(texts.find((e) => e.id === order[0])!.x).toBeCloseTo(b.x, 6);
    expect(page().readingOrder.lettering).toEqual([b.id, a.id]);
  });
});

describe('find and replace', () => {
  function withText() {
    const { store, pageId, page } = setup();
    const a = createTextElement({ x: 0, y: 0, width: 50, height: 10 }, 'The cat sat. Cats nap.');
    const b = balloon(0, 20, 'A CAT? concatenate');
    const c = createSfxElement({ x: 0, y: 40, width: 20, height: 10 }, 'CAT-SCRATCH');
    store.run(addElements, { pageId, elements: [a, b, c] });
    return { store, pageId, page, a, b, c };
  }

  it('finds plain text, whole words, case and regular expressions', () => {
    const { store, a, b, c } = withText();
    const opts = { matchCase: false, wholeWord: false, regex: false };
    expect(findInProject(store.project, 'cat', opts)).toHaveLength(5);
    const whole = findInProject(store.project, 'cat', { ...opts, wholeWord: true });
    expect(whole.map((m) => m.elementId)).toEqual([a.id, b.id, c.id]);
    expect(findInProject(store.project, 'cat', { ...opts, matchCase: true })).toHaveLength(2);
    const re = findInProject(store.project, 'c(a)ts?', { ...opts, regex: true, wholeWord: true });
    expect(re.map((m) => m.match)).toEqual(['cat', 'Cats', 'CAT', 'CAT']);
    expect(re[0]).toMatchObject({ before: 'The ', after: ' sat. Cats nap.' });
    expect(() => findInProject(store.project, '(', { ...opts, regex: true })).toThrow();
    expect(findInProject(store.project, '', opts)).toEqual([]);
  });

  it('replaces all, or one match, in one undo step each', () => {
    const { store, pageId, page, a, b } = withText();
    const opts = { matchCase: false, wholeWord: true, regex: false };
    const { replaced } = store.run(replaceText, { query: 'cat', replacement: 'dog', options: opts });
    expect(replaced).toBe(3);
    const text = (id: string) => (page().elements.find((e) => e.id === id) as { text: string }).text;
    expect(text(a.id)).toBe('The dog sat. Cats nap.');
    expect(text(b.id)).toBe('A dog? concatenate');
    store.undo();
    expect(text(a.id)).toBe('The cat sat. Cats nap.');

    const regex = { matchCase: false, wholeWord: false, regex: true };
    store.run(replaceMatch, {
      pageId,
      id: a.id,
      start: 13,
      query: 'c(a)ts',
      replacement: '[$1]',
      options: regex,
    });
    expect(text(a.id)).toBe('The cat sat. [a] nap.');
    expect(() =>
      store.run(replaceMatch, {
        pageId,
        id: a.id,
        start: 13,
        query: 'cats',
        replacement: 'x',
        options: regex,
      }),
    ).toThrow(CommandError);
    expect(replaceIn('a-b a-b', '(a)-(b)', '$2+$1', regex)).toBe('b+a b+a');
  });
});

describe('script import', () => {
  const SCRIPT = `
PAGE 1
PANEL 1: A rooftop at night. Rain.
CAPTION: Meanwhile, downtown…
1. MAYA (WHISPER): Did you hear that?
2. LEO: Hear what? It's
just rain.
PANEL 2
SFX: KRAK
LEO (SHOUT): Look out!

PAGE 2
PANEL 1
NARRATION: Later.
PANEL 2
PANEL 3
ROBOT (RADIO): Target acquired.
This line has no speaker.
`;

  it('reads pages, panels, speakers, balloon kinds and continued lines', () => {
    const parsed = parseScript(SCRIPT);
    expect(parsed.pages.map((p) => p.number)).toEqual([1, 2]);
    const [p1, p2] = parsed.pages;
    expect(p1!.panels[0]!.description).toBe('A rooftop at night. Rain.');
    expect(p1!.panels[0]!.lines.map((l) => [l.kind, l.balloon, l.speaker ?? null, l.text])).toEqual([
      ['caption', 'caption', null, 'Meanwhile, downtown…'],
      ['dialogue', 'whisper', 'MAYA', 'Did you hear that?'],
      ['dialogue', 'speech', 'LEO', "Hear what? It's just rain."],
    ]);
    expect(p1!.panels[1]!.lines.map((l) => l.kind)).toEqual(['sfx', 'dialogue']);
    expect(p1!.panels[1]!.lines[1]!.balloon).toBe('shout');
    expect(p2!.panels.map((p) => p.number)).toEqual([1, 2, 3]);
    expect(p2!.panels[0]!.lines[0]!.balloon).toBe('narration');
    // The unspeakered line carries on the robot's line.
    expect(p2!.panels[2]!.lines[0]).toMatchObject({
      balloon: 'electronic',
      text: 'Target acquired. This line has no speaker.',
    });
    expect(balloonForModifier('O.S.')).toBe('speech');
    expect(balloonForModifier('thinking')).toBe('thought');
    expect(parseScript('just some words').warnings).toHaveLength(1);
  });

  it('picks the smallest template with enough panels', () => {
    expect(templateForPanels(2).layout.panels.length).toBe(2);
    expect(templateForPanels(4).layout.panels.length).toBe(4);
    expect(templateForPanels(7).layout.panels.length).toBe(8);
    expect(templateForPanels(30).layout.panels.length).toBe(9);
  });

  it('previews and imports onto existing and new pages, in one undo step', () => {
    const project = createProject({ name: 'Script', chapters: 1, pagesPerChapter: 1 });
    const store = new DocumentStore(project);
    const chapter = store.project.chapters[0]!;
    const first = chapter.pageIds[0]!;
    const plan = planScript(store.project, parseScript(SCRIPT), { chapterId: chapter.id });
    expect(plan.newPages).toBe(1);
    expect(plan.pages[0]).toMatchObject({
      pageId: first,
      panels: 1,
      needed: 2,
      balloons: 3,
      captions: 1,
      sfx: 1,
    });
    expect(plan.pages[0]!.template!.panels).toBe(2);
    expect(plan.pages[1]).toMatchObject({ pageId: null, needed: 3 });

    const result = store.run(importScript, { chapterId: chapter.id, script: SCRIPT });
    expect(result.newPages).toBe(1);
    expect(store.project.chapters[0]!.pageIds).toHaveLength(2);
    const page1 = store.project.pages[first]!;
    expect(page1.layout.panels).toHaveLength(2);
    const reading = pageReading(page1, store.project.settings);
    const [panel1, panel2] = reading.panels;
    const byId = new Map(page1.elements.map((e) => [e.id, e]));
    const kinds = (ids: string[]) =>
      ids.map((id) => {
        const e = byId.get(id as never)!;
        return e.type === 'balloon' ? `${e.kind}:${e.speaker ?? ''}` : e.type;
      });
    // Lettering lands in its panel in reading order.
    expect(kinds(panel1!.lettering)).toEqual(['caption:', 'whisper:MAYA', 'speech:LEO']);
    expect(kinds(panel2!.lettering)).toEqual(['shout:LEO']);
    expect(page1.elements.some((e) => e.type === 'sfx' && e.text === 'KRAK')).toBe(true);
    expect(page1.layout.panels.find((p) => p.id === panel1!.id)!.notes).toBe('A rooftop at night. Rain.');
    const page2 = store.project.pages[store.project.chapters[0]!.pageIds[1]!]!;
    expect(page2.layout.panels).toHaveLength(3);

    store.undo();
    expect(store.project.chapters[0]!.pageIds).toEqual([first]);
    expect(store.project.pages[first]!.elements).toHaveLength(0);
    expect(() => store.run(importScript, { chapterId: chapter.id, script: 'nothing here' })).toThrow(
      CommandError,
    );
  });

  it('keeps lettering inside panels that are not rectangles', () => {
    const { store, pageId, page } = setup();
    const live = liveArea(store.project.settings);
    // A steep diagonal: each triangle's bounding box covers most of the other.
    store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 1, y: -1.2 },
    });
    const chapterId = store.project.chapters[0]!.id;
    const script = [
      'PAGE 1',
      'PANEL 1',
      'CAPTION: One',
      'A: Two',
      'B: Three',
      'A: Four',
      'PANEL 2',
      'B: Five',
      'A: Six',
      'B: Seven',
    ].join('\n');
    store.run(importScript, { chapterId, startPageId: pageId, script });
    const reading = pageReading(page(), store.project.settings);
    const text = new Map(page().elements.map((e) => [e.id, e.type === 'balloon' ? e.text : '']));
    expect(reading.panels.map((p) => p.lettering.map((id) => text.get(id)))).toEqual([
      ['One', 'Two', 'Three', 'Four'],
      ['Five', 'Six', 'Seven'],
    ]);
  });
});

describe('schema 10 migration', () => {
  it('adds reading orders and word limits', () => {
    const project = createProject({ name: 'Old' });
    const pageId = orderedPageIds(project)[0]!;
    const old = JSON.parse(JSON.stringify({ ...project, schemaVersion: 9 }));
    delete old.wordLimits;
    delete old.pages[pageId].readingOrder;
    const loaded = loadProject(old);
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.wordLimits).toEqual({ balloon: 25, page: 210 });
    expect(loaded.pages[pageId]!.readingOrder).toEqual({ panels: [], lettering: [] });
  });
});
