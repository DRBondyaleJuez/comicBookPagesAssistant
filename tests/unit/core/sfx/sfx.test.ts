import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'opentype.js';
import {
  newSfx,
  sfxFromText,
  sfxGeometry,
  sfxPathFromShape,
  textOnlyFont,
  warpMap,
  type SfxFont,
  type SfxSpec,
} from '@core/sfx';
import {
  CommandError,
  DocumentStore,
  addAssets,
  addElements,
  attachSfxPath,
  convertTextToSfx,
  detachSfxPath,
  removeAssets,
  updateSfx,
} from '@core/commands';
import { assetUses } from '@core/assets';
import {
  CURRENT_SCHEMA_VERSION,
  createProject,
  createShapeElement,
  createSfxElement,
  createTextElement,
  loadProject,
  newId,
  orderedPageIds,
  type Point,
  type SfxElement,
} from '@core/model';
import { sfxFontFrom } from '@services/fonts/outlines';

/** Every letter is a 0.5 × 0.7 em block on the baseline, 0.6 em wide. */
const blockFont: SfxFont = {
  ascender: 0.8,
  descender: -0.2,
  glyph: () => ({
    advance: 0.6,
    path: [
      { op: 'M', x: 0.05, y: -0.7 },
      { op: 'L', x: 0.55, y: -0.7 },
      { op: 'L', x: 0.55, y: 0 },
      { op: 'L', x: 0.05, y: 0 },
      { op: 'Z' },
    ],
  }),
};

const spec = (overrides: Partial<SfxSpec> = {}): SfxSpec => {
  const e = createSfxElement({ x: 0, y: 0, width: 100, height: 40 }, 'BOOM');
  return { ...e, letterSpacing: 0, ...overrides };
};

/** Center of the points' bounds. */
const center = (pts: Point[]) => {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};
const glyphCenters = (s: SfxSpec, font = blockFont) =>
  sfxGeometry(s, font).glyphs.map((g) => center(g.contours!.flat()));

describe('SFX layout', () => {
  it('fits the letters in the box, keeping their proportions unless stretched', () => {
    const g = sfxGeometry(spec(), blockFont);
    expect(g.glyphs).toHaveLength(4);
    // 4 letters: 2.3 em wide, 0.7 em tall → limited by the box width.
    expect(g.bounds.width).toBeCloseTo(100, 3);
    expect(g.bounds.height).toBeCloseTo((100 * 0.7) / 2.3, 3);
    expect(g.bounds.y + g.bounds.height / 2).toBeCloseTo(20, 3);
    expect(g.aspect).toBeCloseTo(2.3 / 0.7, 3);
    const stretched = sfxGeometry(spec({ stretch: true }), blockFont);
    expect(stretched.bounds.width).toBeCloseTo(100, 3);
    expect(stretched.bounds.height).toBeCloseTo(40, 3);
  });

  it('skips spaces but keeps their room, and stacks lines', () => {
    const one = sfxGeometry(spec({ text: 'A B' }), blockFont);
    expect(one.glyphs.map((g) => g.char)).toEqual(['A', 'B']);
    const two = glyphCenters(spec({ text: 'AB\nCD' }));
    expect(two[2]!.y).toBeGreaterThan(two[0]!.y);
  });

  it('bends the word with warps', () => {
    const flat = glyphCenters(spec({ text: 'ABCDE' }));
    const arc = glyphCenters(spec({ text: 'ABCDE', warp: { kind: 'arc', amount: 0.5 } }));
    // The middle letter rises above the ends; flat letters line up.
    expect(flat[2]!.y).toBeCloseTo(flat[0]!.y, 6);
    expect(arc[2]!.y).toBeLessThan(arc[0]!.y - 1);
    expect(arc[0]!.y).toBeCloseTo(arc[4]!.y, 3);
    const sag = glyphCenters(spec({ text: 'ABCDE', warp: { kind: 'arc', amount: -0.5 } }));
    expect(sag[2]!.y).toBeGreaterThan(sag[0]!.y + 1);
  });

  it('makes the far end smaller in perspective and the right end taller with rise', () => {
    const height = (s: SfxSpec, i: number) => {
      const pts = sfxGeometry(s, blockFont).glyphs[i]!.contours!.flat();
      return Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
    };
    const persp = spec({ text: 'ABCDE', warp: { kind: 'perspective', amount: 0.8 } });
    expect(height(persp, 0)).toBeLessThan(height(persp, 4) * 0.5);
    const rise = spec({ text: 'ABCDE', warp: { kind: 'rise', amount: 0.6 } });
    expect(height(rise, 4)).toBeGreaterThan(height(rise, 0));
    // Rise keeps the letters standing on one baseline.
    const bottoms = sfxGeometry(rise, blockFont).glyphs.map((g) =>
      Math.max(...g.contours!.flat().map((p) => p.y)),
    );
    expect(bottoms[0]).toBeCloseTo(bottoms[4]!, 3);
  });

  it('maps the warp exactly at zero amount and keeps arc lengths along the middle line', () => {
    const id = warpMap({ kind: 'wave', amount: 0 }, 10, 2);
    expect(id({ x: 3, y: 1 })).toEqual({ x: 3, y: 1 });
    const arc = warpMap({ kind: 'arc', amount: 1 }, 10, 2);
    // A half circle: the ends of the middle line meet the center's height.
    const left = arc({ x: 0, y: 1 });
    const right = arc({ x: 10, y: 1 });
    expect(left.y).toBeCloseTo(right.y, 6);
    expect(right.x - left.x).toBeCloseTo((2 * 10) / Math.PI, 6);
  });

  it('jitters letters repeatably by seed, without reshuffling earlier letters on edits', () => {
    const jitter = { rotation: 20, scale: 0.3, seed: 7 };
    const a = sfxGeometry(spec({ text: 'BOOM', jitter, stretch: true }), blockFont);
    const b = sfxGeometry(spec({ text: 'BOOM', jitter, stretch: true }), blockFont);
    expect(a.glyphs.map((g) => g.matrix)).toEqual(b.glyphs.map((g) => g.matrix));
    const c = sfxGeometry(spec({ text: 'BOOM', jitter: { ...jitter, seed: 8 }, stretch: true }), blockFont);
    expect(c.glyphs[0]!.matrix).not.toEqual(a.glyphs[0]!.matrix);
    // Per-letter rotation shows in the glyph matrix (no rotation = no shear terms).
    const plain = sfxGeometry(spec({ text: 'BOOM' }), blockFont);
    expect(plain.glyphs[0]!.matrix[1]).toBeCloseTo(0, 9);
    expect(Math.abs(a.glyphs[0]!.matrix[1])).toBeGreaterThan(0);
    // Shake moves letters up and down.
    const shaken = glyphCenters(spec({ text: 'ABCDE', warp: { kind: 'shake', amount: 1 } }));
    expect(new Set(shaken.map((p) => Math.round(p.y * 100))).size).toBeGreaterThan(1);
  });

  it('sets letters along a path, standing on it', () => {
    const path = {
      points: [
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ],
      curves: [],
      start: 0,
    };
    const g = sfxGeometry(spec({ text: 'ABCD', path }), blockFont);
    // A straight path along the box bottom: letters sit on it and span it.
    const pts = g.glyphs.flatMap((gl) => gl.contours!.flat());
    expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(40, 3);
    expect(Math.min(...pts.map((p) => p.x))).toBeGreaterThan(0);
    expect(Math.max(...pts.map((p) => p.x))).toBeLessThan(100);
    // A vertical path going down turns letters on their side.
    const down = sfxGeometry(
      spec({
        text: 'AB',
        path: {
          points: [
            { x: 0.5, y: 0 },
            { x: 0.5, y: 1 },
          ],
          curves: [],
          start: 0,
        },
      }),
      blockFont,
    );
    const [a, b] = down.glyphs.map((gl) => center(gl.contours!.flat()));
    expect(b!.y).toBeGreaterThan(a!.y);
    expect(a!.x).toBeGreaterThan(50);
  });

  it('lays out letters to draw as text when the font has no outlines', () => {
    const font = textOnlyFont((t) => t.length * 0.5);
    const g = sfxGeometry(spec({ text: 'POW' }), font);
    expect(g.glyphs.every((gl) => gl.contours === null)).toBe(true);
    expect(g.bounds.height).toBeCloseTo(40, 3);
    // Matrices map em units to mm: a 1 em letter is drawn about 40 mm tall.
    const [a, , , d] = g.glyphs[0]!.matrix;
    expect(a).toBeCloseTo(40, 3);
    expect(d).toBeCloseTo(40, 3);
  });

  it('reads real glyph outlines from a bundled WOFF font', () => {
    const bytes = readFileSync('node_modules/@fontsource/bangers/files/bangers-latin-400-normal.woff');
    const font = sfxFontFrom(
      parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
    );
    expect(font.ascender).toBeGreaterThan(0.5);
    expect(font.descender).toBeLessThan(0);
    const b = font.glyph('B');
    expect(b.advance).toBeGreaterThan(0.2);
    expect(b.path!.length).toBeGreaterThan(4);
    const g = sfxGeometry(spec({ text: 'BOOM!' }), font);
    expect(g.glyphs).toHaveLength(5);
    expect(g.glyphs[0]!.contours!.length).toBeGreaterThanOrEqual(2); // B has counters
  });
});

describe('SFX elements and commands', () => {
  function setup() {
    const store = new DocumentStore(createProject({ name: 'SFX' }));
    const pageId = orderedPageIds(store.project)[0]!;
    const get = (id: string) => store.project.pages[pageId]!.elements.find((e) => e.id === id);
    return { store, pageId, get };
  }

  it('creates SFX with a box shaped like the word', () => {
    const e = newSfx({ x: 50, y: 50 }, 'KRAKOOM');
    expect(e.width).toBeGreaterThan(e.height * 2);
    expect(e.x + e.width / 2).toBeCloseTo(50, 6);
  });

  it('converts text to SFX in place', () => {
    const { store, pageId, get } = setup();
    const t = createTextElement({ x: 10, y: 10, width: 40, height: 12 }, 'blam');
    t.style = {
      ...t.style,
      fontFamily: 'Luckiest Guy',
      color: '#d7263d',
      outline: { color: '#000000', width: 0.5 },
    };
    store.run(addElements, { pageId, elements: [t] });
    store.run(convertTextToSfx, { pageId, ids: [t.id] });
    const s = get(t.id) as SfxElement;
    expect(s.type).toBe('sfx');
    expect(s).toMatchObject({ text: 'blam', fontFamily: 'Luckiest Guy', x: 10, width: 40 });
    expect(s.fill).toEqual({ type: 'color', color: '#d7263d' });
    expect(s.outlines).toEqual([{ color: '#000000', width: 0.5 }]);
    expect(sfxFromText(t).id).toBe(t.id);
    store.undo();
    expect(get(t.id)!.type).toBe('text');
    expect(() => store.run(convertTextToSfx, { pageId, ids: [t.id] })).not.toThrow();
    expect(() => store.run(convertTextToSfx, { pageId, ids: [t.id] })).toThrow(CommandError);
  });

  it('updates warps, outlines, depth and shadow, merging drags into one undo step', () => {
    const { store, pageId, get } = setup();
    const e = createSfxElement({ x: 0, y: 0, width: 40, height: 20 }, 'POW');
    store.run(addElements, { pageId, elements: [e] });
    store.run(updateSfx, { pageId, ids: [e.id], patch: { warp: { kind: 'wave' } } });
    store.run(updateSfx, { pageId, ids: [e.id], patch: { warp: { amount: 0.2 } }, merge: 'w' });
    store.run(updateSfx, { pageId, ids: [e.id], patch: { warp: { amount: 0.9 } }, merge: 'w' });
    expect((get(e.id) as SfxElement).warp).toEqual({ kind: 'wave', amount: 0.9 });
    store.undo();
    expect((get(e.id) as SfxElement).warp).toEqual({ kind: 'wave', amount: 0.5 });
    store.run(updateSfx, {
      pageId,
      ids: [e.id],
      patch: {
        extrude: { depth: 3 },
        shadow: {},
        outlines: [
          { color: '#000000', width: 0.5 },
          { color: '#ffffff', width: 1 },
          { color: '#ff0000', width: 0.5 },
        ],
      },
    });
    const s = get(e.id) as SfxElement;
    expect(s.extrude).toMatchObject({ depth: 3, angle: 45 });
    expect(s.shadow).not.toBeNull();
    expect(s.outlines).toHaveLength(3);
    expect(() =>
      store.dispatch({
        type: 'sfx.update',
        payload: { pageId, ids: [e.id], patch: { outlines: [...s.outlines, s.outlines[0]] } },
      }),
    ).toThrow();
  });

  it('puts SFX on a pen path and takes it off again', () => {
    const { store, pageId, get } = setup();
    const e = createSfxElement({ x: 0, y: 0, width: 40, height: 20 }, 'ZOOM');
    const path = createShapeElement({ x: 20, y: 80, width: 60, height: 10 }, 'path', {
      points: [
        { x: 0, y: 1 },
        { x: 0.5, y: 0 },
        { x: 1, y: 1 },
      ],
      curves: [],
      closed: false,
    });
    store.run(addElements, { pageId, elements: [e, path] });
    store.run(attachSfxPath, { pageId, id: e.id, pathId: path.id });
    const s = get(e.id) as SfxElement;
    expect(get(path.id)).toBeUndefined();
    expect(s.path!.points).toHaveLength(3);
    // The box grows above the path to hold the letters; the path keeps its place on the page.
    expect(s.y).toBeLessThan(80);
    const top = s.path!.points[1]!;
    expect(s.x + top.x * s.width).toBeCloseTo(50, 6);
    expect(s.y + top.y * s.height).toBeCloseTo(80, 6);
    store.run(updateSfx, { pageId, ids: [e.id], patch: { pathStart: 0.2 } });
    expect((get(e.id) as SfxElement).path!.start).toBe(0.2);
    store.run(detachSfxPath, { pageId, id: e.id });
    expect((get(e.id) as SfxElement).path).toBeNull();
    store.undo();
    store.undo();
    store.undo();
    expect(get(path.id)).toBeDefined();
    const rect = createShapeElement({ x: 0, y: 0, width: 10, height: 10 });
    store.run(addElements, { pageId, elements: [rect] });
    expect(() => store.run(attachSfxPath, { pageId, id: e.id, pathId: rect.id })).toThrow(CommandError);
  });

  it('keeps a pen path in place when it becomes an SFX path', () => {
    const { box, path } = sfxPathFromShape(
      {
        x: 10,
        y: 10,
        width: 50,
        height: 1,
        rotation: 0,
        points: [
          { x: 0, y: 0.5 },
          { x: 1, y: 0.5 },
        ],
        curves: [],
      },
      'HI',
    );
    expect(box.height).toBeGreaterThan(10);
    expect(box.x + path.points[0]!.x * box.width).toBeCloseTo(10, 6);
    expect(box.y + path.points[0]!.y * box.height).toBeCloseTo(10.5, 6);
  });

  it('counts image patterns as asset uses and clears them when the image is deleted', () => {
    const { store, pageId, get } = setup();
    const asset = {
      id: newId('asset'),
      hash: 'c'.repeat(64),
      name: 'Dots',
      mime: 'image/png',
      bytes: 1000,
      width: 200,
      height: 100,
      hasAlpha: false,
      createdAt: new Date().toISOString(),
    };
    store.run(addAssets, { assets: [asset] });
    const e = createSfxElement({ x: 0, y: 0, width: 40, height: 20 }, 'POW', {
      fill: { type: 'pattern', assetId: asset.id, size: 8 },
    });
    store.run(addElements, { pageId, elements: [e] });
    const use = assetUses(store.project).find((u) => u.targetId === e.id)!;
    expect(use).toMatchObject({ kind: 'sfx', frame: { width: 8, height: 4 } });
    store.run(removeAssets, { ids: [asset.id] });
    expect((get(e.id) as SfxElement).fill.type).toBe('color');
  });

  it('loads schema 8 projects', () => {
    const project = createProject({ name: 'Old' });
    const loaded = loadProject(JSON.parse(JSON.stringify({ ...project, schemaVersion: 8 })));
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
