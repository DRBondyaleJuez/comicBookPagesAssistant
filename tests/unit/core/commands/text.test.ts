import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CommandError,
  DocumentStore,
  addElements,
  addFonts,
  addTextStyle,
  removeFonts,
  removeTextStyle,
  transformElements,
  updateText,
  updateTextStyle,
} from '@core/commands';
import {
  CURRENT_SCHEMA_VERSION,
  createGroupElement,
  createProject,
  createTextElement,
  loadProject,
  newId,
  orderedPageIds,
  type TextElement,
} from '@core/model';
import { PT_TO_MM, approximateMeasurer, setTextMeasurer, type TextMeasurer } from '@core/text';

const mono: TextMeasurer = (text, font) => [...text].length * font.size * 0.5;

beforeEach(() => setTextMeasurer(mono));
afterEach(() => setTextMeasurer(approximateMeasurer));

function setup() {
  const store = new DocumentStore(createProject({ name: 'Letters' }));
  const pageId = orderedPageIds(store.project)[0]!;
  return { store, pageId };
}

const text = (store: DocumentStore, pageId: string, id: string) =>
  store.project.pages[pageId as `pg_${string}`]!.elements.find((e) => e.id === id) as TextElement;

describe('text commands', () => {
  it('sizes auto-width text when it is added and when it changes', () => {
    const { store, pageId } = setup();
    const t = createTextElement({ x: 10, y: 10, width: 1, height: 1 }, 'abc', {
      autoFit: 'autoWidth',
      style: {
        ...createTextElement({ x: 0, y: 0, width: 1, height: 1 }, '').style,
        align: 'left',
        allCaps: false,
      },
    });
    store.run(addElements, { pageId, elements: [t] });
    const size = t.style.fontSize * PT_TO_MM;
    expect(text(store, pageId, t.id).width).toBeCloseTo(1.5 * size, 2);
    expect(text(store, pageId, t.id).height).toBeCloseTo(size * t.style.lineHeight, 5);

    store.run(updateText, { pageId, ids: [t.id], patch: { text: 'abcdef' } });
    expect(text(store, pageId, t.id).width).toBeCloseTo(3 * size, 2);
    expect(text(store, pageId, t.id).x).toBe(10);
    store.undo();
    expect(text(store, pageId, t.id).text).toBe('abc');
  });

  it('keeps the center of centered auto-width text', () => {
    const { store, pageId } = setup();
    const t = createTextElement({ x: 10, y: 10, width: 1, height: 1 }, 'ab', { autoFit: 'autoWidth' });
    store.run(addElements, { pageId, elements: [t] });
    const before = text(store, pageId, t.id);
    const center = before.x + before.width / 2;
    store.run(updateText, { pageId, ids: [t.id], patch: { text: 'abcdefgh' } });
    const after = text(store, pageId, t.id);
    expect(after.x + after.width / 2).toBeCloseTo(center, 6);
  });

  it('turns auto-width into grow-height when resized by hand', () => {
    const { store, pageId } = setup();
    const t = createTextElement({ x: 0, y: 0, width: 1, height: 1 }, 'aaaa bbbb cccc', {
      autoFit: 'autoWidth',
    });
    store.run(addElements, { pageId, elements: [t] });
    store.run(transformElements, { pageId, changes: [{ id: t.id, width: 20 }] });
    const after = text(store, pageId, t.id);
    expect(after.autoFit).toBe('growBox');
    expect(after.width).toBe(20);
    expect(after.height).toBeGreaterThan(t.style.fontSize * PT_TO_MM * t.style.lineHeight * 1.5);
  });

  it('restyles text and detaches it from its shared style', () => {
    const { store, pageId } = setup();
    const t = createTextElement({ x: 0, y: 0, width: 30, height: 10 }, 'Hey', { styleId: 'tst_dialogue' });
    store.run(addElements, { pageId, elements: [t] });
    store.run(updateText, {
      pageId,
      ids: [t.id],
      patch: { style: { fontFamily: 'Bangers', outline: { width: 0.4 }, shadow: { offsetX: 1 } } },
    });
    const after = text(store, pageId, t.id);
    expect(after.style.fontFamily).toBe('Bangers');
    expect(after.style.outline).toEqual({ color: '#ffffff', width: 0.4 });
    expect(after.style.shadow).toMatchObject({ offsetX: 1, opacity: 0.6 });
    expect(after.styleId).toBeUndefined();
  });

  it('applies, redefines and deletes shared text styles across the project', () => {
    const { store, pageId } = setup();
    const a = createTextElement({ x: 0, y: 0, width: 30, height: 10 }, 'One');
    const b = createTextElement({ x: 0, y: 20, width: 30, height: 10 }, 'Two');
    store.run(addElements, { pageId, elements: [a, createGroupElement([b])] });
    store.run(updateText, { pageId, ids: [a.id, b.id], patch: { styleId: 'tst_sfx' } });
    expect(text(store, pageId, a.id).style.fontFamily).toBe('Bangers');

    store.run(updateTextStyle, { id: 'tst_sfx', style: { color: '#00ff00' } });
    expect(text(store, pageId, a.id).style.color).toBe('#00ff00');
    const group = store.project.pages[pageId]!.elements[1]!;
    expect(
      group.type === 'group' && group.children[0]!.type === 'text' && group.children[0]!.style.color,
    ).toBe('#00ff00');

    const id = newId('textStyle');
    store.run(addTextStyle, {
      style: { id, name: 'Whisper', style: text(store, pageId, a.id).style },
      link: { pageId, ids: [a.id] },
    });
    expect(text(store, pageId, a.id).styleId).toBe(id);
    expect(() =>
      store.run(addTextStyle, { style: { id: newId('textStyle'), name: 'whisper', style: a.style } }),
    ).toThrow(/already a style/);

    store.run(removeTextStyle, { id });
    expect(text(store, pageId, a.id).styleId).toBeUndefined();
    expect(text(store, pageId, a.id).style.color).toBe('#00ff00');
  });

  it('refuses text commands on other elements', () => {
    const { store, pageId } = setup();
    const panelOnly = store.project.pages[pageId]!.elements;
    expect(panelOnly).toHaveLength(0);
    expect(() => store.run(updateText, { pageId, ids: [newId('element')], patch: { text: 'x' } })).toThrow(
      CommandError,
    );
  });

  it('adds and removes uploaded fonts, refusing duplicate faces', () => {
    const { store } = setup();
    const font = {
      id: newId('font'),
      family: 'Inkwell',
      source: 'user' as const,
      hash: 'c'.repeat(64),
      weight: 700,
    };
    store.run(addFonts, { fonts: [font] });
    expect(store.project.fonts).toHaveLength(1);
    expect(() =>
      store.run(addFonts, { fonts: [{ ...font, id: newId('font'), hash: 'd'.repeat(64) }] }),
    ).toThrow(/already in the project/);
    expect(() =>
      store.run(addFonts, { fonts: [{ id: newId('font'), family: 'X', source: 'user' }] }),
    ).toThrow(/hash/);
    store.run(removeFonts, { ids: [font.id] });
    expect(store.project.fonts).toHaveLength(0);
  });
});

describe('schema 6 migration', () => {
  it('adds text shadows, resets letter spacing and seeds the text styles', () => {
    const project = createProject({ name: 'Old' });
    const pageId = orderedPageIds(project)[0]!;
    const old = JSON.parse(JSON.stringify({ ...project, schemaVersion: 5 }));
    delete old.textStyles;
    const t = createTextElement({ x: 0, y: 0, width: 10, height: 10 }, 'Hi') as unknown as Record<
      string,
      unknown
    >;
    const style: Record<string, unknown> = { ...(t.style as Record<string, unknown>), letterSpacing: 2 };
    delete style.shadow;
    old.pages[pageId].elements = [{ ...t, style }];
    const loaded = loadProject(old);
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.textStyles.map((s) => s.name)).toEqual(['Dialogue', 'Caption', 'SFX']);
    const migrated = loaded.pages[pageId]!.elements[0] as TextElement;
    expect(migrated.style.shadow).toBeNull();
    expect(migrated.style.letterSpacing).toBe(0);
  });
});
