import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BALLOON_KINDS,
  balloonBody,
  balloonBridge,
  balloonTails,
  balloonTextArea,
  bendForHandle,
  fitBalloonBox,
  flattenPath,
  newBalloon,
  pathToSvg,
  tailHandles,
} from '@core/balloons';
import {
  CommandError,
  DocumentStore,
  addElements,
  linkBalloons,
  setBalloonDefault,
  setBalloonTails,
  transformElements,
  updateBalloons,
  updateText,
} from '@core/commands';
import {
  CURRENT_SCHEMA_VERSION,
  createBalloonElement,
  createProject,
  loadProject,
  orderedPageIds,
  type BalloonElement,
  type BalloonKind,
  type Point,
} from '@core/model';
import { approximateMeasurer, setTextMeasurer, shrinkScale, type TextMeasurer } from '@core/text';

const mono: TextMeasurer = (text, font) => [...text].length * font.size * 0.5;

beforeEach(() => setTextMeasurer(mono));
afterEach(() => setTextMeasurer(approximateMeasurer));

const KINDS = BALLOON_KINDS.map((k) => k.kind);

function balloon(kind: BalloonKind, overrides: Partial<BalloonElement> = {}) {
  return createBalloonElement({ x: 20, y: 30, width: 40, height: 24 }, 'Hello there', kind, {
    id: 'el_test' as BalloonElement['id'],
    ...overrides,
  });
}

function bounds(points: Point[]) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

/** Ray casting: whether a point is inside a polygon. */
function inside(poly: Point[], p: Point) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

describe('balloon bodies', () => {
  it.each(KINDS)('%s fills its box without spilling out', (kind) => {
    const e = balloon(kind);
    const poly = flattenPath(balloonBody(e))[0]!;
    const b = bounds(poly);
    const slack = 0.06 * e.width;
    expect(b.x1).toBeGreaterThan(e.x - slack);
    expect(b.x2).toBeLessThan(e.x + e.width + slack);
    expect(b.y1).toBeGreaterThan(e.y - slack);
    expect(b.y2).toBeLessThan(e.y + e.height + slack);
    // ...and reaches close to every side.
    expect(b.x2 - b.x1).toBeGreaterThan(e.width * 0.85);
    expect(b.y2 - b.y1).toBeGreaterThan(e.height * 0.85);
    expect(pathToSvg(balloonBody(e))).toMatch(/^M.*Z$/);
  });

  it.each(KINDS)('%s keeps its text area inside the outline', (kind) => {
    const e = balloon(kind);
    const poly = flattenPath(balloonBody(e), 24)[0]!;
    const a = balloonTextArea(e);
    expect(a.width).toBeGreaterThan(0);
    for (const p of [
      { x: a.x, y: a.y },
      { x: a.x + a.width, y: a.y },
      { x: a.x, y: a.y + a.height },
      { x: a.x + a.width, y: a.y + a.height },
    ]) {
      expect(inside(poly, p)).toBe(true);
    }
  });

  it('draws the same irregular outline every time, seeded by the id', () => {
    const a = balloon('shout', { look: { points: 14, depth: 0.5, jitter: 0.6 } });
    const b = balloon('shout', { look: { points: 14, depth: 0.5, jitter: 0.6 } });
    const c = balloon('shout', {
      id: 'el_other' as BalloonElement['id'],
      look: { points: 14, depth: 0.5, jitter: 0.6 },
    });
    expect(pathToSvg(balloonBody(a))).toBe(pathToSvg(balloonBody(b)));
    expect(pathToSvg(balloonBody(a))).not.toBe(pathToSvg(balloonBody(c)));
  });

  it('uses the look for clouds, bursts and electronic teeth', () => {
    const count = (kind: BalloonKind, points: number) =>
      balloonBody(balloon(kind, { look: { points, depth: 0.5, jitter: 0 } })).length;
    expect(count('thought', 9)).toBe(9 + 2); // move, 9 bumps, close
    expect(count('shout', 10)).toBe(10 * 2 + 1);
    expect(count('electronic', 12)).toBe(12 * 2 + 1);
  });
});

describe('balloon tails', () => {
  it('ends a speech tail at its tip, bending with the bend', () => {
    const e = balloon('speech', { tails: [{ tip: { x: 30, y: 80 }, baseWidth: 6, bend: 0.4 }] });
    const [tail] = balloonTails(e);
    const points = flattenPath(tail!)[0]!;
    expect(points.some((p) => Math.hypot(p.x - 30, p.y - 80) < 1e-6)).toBe(true);
    const straight = balloonTails({ ...e, tails: [{ ...e.tails[0]!, bend: 0 }] })[0]!;
    expect(pathToSvg(tail!)).not.toBe(pathToSvg(straight));
  });

  it('turns the bend handle back into the same bend, also when rotated', () => {
    for (const rotation of [0, 35]) {
      const e = balloon('speech', { rotation, tails: [{ tip: { x: 70, y: 90 }, baseWidth: 6, bend: -0.6 }] });
      const handle = tailHandles(e)[0]!;
      expect(handle.tip).toEqual({ x: 70, y: 90 });
      expect(bendForHandle(e, e.tails[0]!, handle.bend)).toBeCloseTo(-0.6, 3);
    }
  });

  it('gives thought balloons a trail of shrinking bubbles and captions no tail', () => {
    const thought = balloon('thought', { tails: [{ tip: { x: 30, y: 90 }, baseWidth: 4, bend: 0 }] });
    const trail = balloonTails(thought);
    expect(trail).toHaveLength(3);
    const sizes = trail.map((p) => {
      const b = bounds(flattenPath(p)[0]!);
      return b.x2 - b.x1;
    });
    expect(sizes[0]).toBeGreaterThan(sizes[1]!);
    expect(sizes[1]).toBeGreaterThan(sizes[2]!);
    expect(
      balloonTails(balloon('caption', { tails: [{ tip: { x: 0, y: 0 }, baseWidth: 4, bend: 0 }] })),
    ).toEqual([]);
    expect(balloonTails(balloon('electronic'))).toHaveLength(1);
  });
});

describe('balloon fitting', () => {
  it.each(KINDS)('sizes a %s balloon so its text fits without shrinking', (kind) => {
    const e = balloon(kind, { text: 'This is a fairly long line of dialogue for the test' });
    const box = fitBalloonBox(e);
    const fitted = { ...e, ...box };
    const area = balloonTextArea(fitted);
    expect(shrinkScale(e.text, e.style, area)).toBe(1);
    // The center stays put.
    expect(box.x + box.width / 2).toBeCloseTo(e.x + e.width / 2, 6);
    expect(box.y + box.height / 2).toBeCloseTo(e.y + e.height / 2, 6);
  });

  it('follows the aspect preference', () => {
    const text = 'One two three four five six seven eight nine ten eleven twelve';
    const wide = fitBalloonBox(balloon('speech', { text, aspect: 4 }));
    const tall = fitBalloonBox(balloon('speech', { text, aspect: 0.5 }));
    expect(wide.width / wide.height).toBeGreaterThan(tall.width / tall.height);
  });

  it('never wraps narrower than the longest word', () => {
    const e = balloon('caption', { text: 'Supercalifragilistic a b', aspect: 0.25, padding: 0 });
    const box = fitBalloonBox(e);
    const word = 'SUPERCALIFRAGILISTIC'.length * e.style.fontSize * (25.4 / 72) * 0.5;
    expect(box.width).toBeGreaterThanOrEqual(word);
  });

  it('links a bridge between two balloons and none when they overlap', () => {
    const a = balloon('speech');
    const b = balloon('speech', { id: 'el_b' as BalloonElement['id'], x: 80 });
    const bridge = balloonBridge(a, b, 3, 0.5);
    expect(bridge).not.toBeNull();
    const fill = bounds(flattenPath(bridge!.fill)[0]!);
    expect(fill.x1).toBeLessThan(a.x + a.width);
    expect(fill.x2).toBeGreaterThan(b.x);
    expect(fill.y2 - fill.y1).toBeCloseTo(3, 1);
    expect(balloonBridge(a, { ...b, x: a.x + 1 }, 3, 0.5)).toBeNull();
  });
});

function setup() {
  const store = new DocumentStore(createProject({ name: 'Balloons' }));
  const pageId = orderedPageIds(store.project)[0]!;
  return { store, pageId };
}

const get = (store: DocumentStore, pageId: string, id: string) =>
  store.project.pages[pageId as `pg_${string}`]!.elements.find((e) => e.id === id) as BalloonElement;

describe('balloon commands', () => {
  it('creates auto-sized balloons that follow their text, until resized by hand', () => {
    const { store, pageId } = setup();
    const e = newBalloon(store.project, 'speech', { x: 50, y: 50 }, 'Hi');
    expect(e.autoSize).toBe(true);
    expect(e.styleId).toBe('tst_dialogue');
    store.run(addElements, { pageId, elements: [e] });
    const small = get(store, pageId, e.id);
    store.run(updateText, { pageId, ids: [e.id], patch: { text: 'Hi there, this is much longer text' } });
    const big = get(store, pageId, e.id);
    expect(big.width).toBeGreaterThan(small.width);
    expect(big.x + big.width / 2).toBeCloseTo(50, 6);

    const tip = big.tails[0]!.tip;
    store.run(transformElements, { pageId, changes: [{ id: e.id, width: 80, height: 30 }] });
    const fixed = get(store, pageId, e.id);
    expect(fixed.autoSize).toBe(false);
    expect(fixed.width).toBe(80);
    // Resizing keeps the tail pointing at the speaker.
    expect(fixed.tails[0]!.tip).toEqual(tip);
    store.run(updateText, { pageId, ids: [e.id], patch: { text: 'Short' } });
    expect(get(store, pageId, e.id).width).toBe(80);
  });

  it('changes kind with its look, dash and tails', () => {
    const { store, pageId } = setup();
    const e = createBalloonElement({ x: 10, y: 10, width: 30, height: 20 }, 'Hey', 'caption');
    store.run(addElements, { pageId, elements: [e] });
    expect(get(store, pageId, e.id).tails).toEqual([]);
    store.run(updateBalloons, { pageId, ids: [e.id], patch: { kind: 'whisper' } });
    const whisper = get(store, pageId, e.id);
    expect(whisper.stroke.dash.length).toBeGreaterThan(0);
    expect(whisper.tails).toHaveLength(1);
    store.run(updateBalloons, { pageId, ids: [e.id], patch: { kind: 'shout' } });
    const shout = get(store, pageId, e.id);
    expect(shout.stroke.dash).toEqual([]);
    expect(shout.look.points).toBe(16);
    store.run(updateBalloons, { pageId, ids: [e.id], patch: { shadow: { blur: 3 }, look: { depth: 0.2 } } });
    expect(get(store, pageId, e.id).shadow?.blur).toBe(3);
    expect(get(store, pageId, e.id).look).toMatchObject({ points: 16, depth: 0.2 });
  });

  it('edits tails, refusing them on captions', () => {
    const { store, pageId } = setup();
    const speech = createBalloonElement({ x: 10, y: 10, width: 30, height: 20 }, 'Hey', 'speech');
    const caption = createBalloonElement({ x: 50, y: 10, width: 30, height: 20 }, 'Later', 'caption');
    store.run(addElements, { pageId, elements: [speech, caption] });
    const tails = [
      { tip: { x: 5, y: 60 }, baseWidth: 5, bend: 0.1 },
      { tip: { x: 40, y: 60 }, baseWidth: 5, bend: -0.1 },
    ];
    store.run(setBalloonTails, { pageId, id: speech.id, tails, merge: 'drag' });
    store.run(setBalloonTails, { pageId, id: speech.id, tails: tails.slice(0, 1), merge: 'drag' });
    expect(get(store, pageId, speech.id).tails).toHaveLength(1);
    store.undo();
    // Both drags merged into one step.
    expect(get(store, pageId, speech.id).tails).toHaveLength(1);
    expect(get(store, pageId, speech.id).tails[0]!.tip).toEqual(speech.tails[0]!.tip);
    expect(() =>
      store.dispatch({ type: 'balloon.setTails', payload: { pageId, id: caption.id, tails } }),
    ).toThrow(CommandError);
  });

  it('links and unlinks balloons', () => {
    const { store, pageId } = setup();
    const a = createBalloonElement({ x: 10, y: 10, width: 30, height: 20 }, 'One', 'speech');
    const b = createBalloonElement({ x: 60, y: 10, width: 30, height: 20 }, 'Two', 'speech');
    store.run(addElements, { pageId, elements: [a, b] });
    store.run(linkBalloons, { pageId, id: b.id, to: a.id });
    store.run(linkBalloons, { pageId, id: a.id, to: b.id, width: 4 });
    expect(get(store, pageId, a.id).link).toEqual({ to: b.id, width: 4 });
    // Only one bridge per pair.
    expect(get(store, pageId, b.id).link).toBeNull();
    expect(() => store.dispatch({ type: 'balloon.link', payload: { pageId, id: a.id, to: a.id } })).toThrow(
      CommandError,
    );
    store.run(linkBalloons, { pageId, id: a.id, to: null });
    expect(get(store, pageId, a.id).link).toBeNull();
  });

  it('remembers a default look per kind for new balloons', () => {
    const { store } = setup();
    const style = {
      fill: { type: 'color' as const, color: '#ffeeaa' },
      stroke: { color: '#112233', width: 0.8, dash: [] },
      padding: 4,
      look: { points: 20, depth: 0.8, jitter: 0.2 },
      shadow: null,
      aspect: 2,
      textStyleId: 'tst_sfx' as const,
    };
    store.run(setBalloonDefault, { kind: 'shout', style });
    const e = newBalloon(store.project, 'shout', { x: 0, y: 0 }, 'BOOM');
    expect(e.fill).toEqual(style.fill);
    expect(e.look).toEqual(style.look);
    expect(e.padding).toBe(4);
    expect(e.styleId).toBe('tst_sfx');
    expect(newBalloon(store.project, 'caption', { x: 0, y: 0 }).styleId).toBe('tst_caption');
    store.run(setBalloonDefault, { kind: 'shout', style: null });
    expect(store.project.balloonStyles.shout).toBeUndefined();
  });
});

describe('schema 7 migration', () => {
  it('gives old balloons fixed sizes, a look and no link', () => {
    const project = createProject({ name: 'Old' });
    const pageId = orderedPageIds(project)[0]!;
    const old = JSON.parse(JSON.stringify({ ...project, schemaVersion: 6 }));
    delete old.balloonStyles;
    const b = createBalloonElement(
      { x: 0, y: 0, width: 30, height: 20 },
      'Hi',
      'thought',
    ) as unknown as Record<string, unknown>;
    for (const key of ['autoSize', 'aspect', 'look', 'shadow', 'link']) delete b[key];
    old.pages[pageId].elements = [b];
    const loaded = loadProject(old);
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.balloonStyles).toEqual({});
    const migrated = loaded.pages[pageId]!.elements[0] as BalloonElement;
    expect(migrated).toMatchObject({ autoSize: false, aspect: 1.6, shadow: null, link: null });
    expect(migrated.look.points).toBe(11);
  });
});
