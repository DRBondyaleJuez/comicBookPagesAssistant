import { createGradient } from '../fill/gradient';
import { DEFAULT_TEXT_STYLE, cloneTextStyle, createImageFill } from './factories';
import { newId } from './ids';
import type { Rect } from './primitives';
import type {
  BalloonElement,
  BalloonKind,
  BalloonLook,
  Element,
  AssetRef,
  FxEffect,
  FxElement,
  GroupElement,
  ImageElement,
  ShapeElement,
  ShapeKind,
  SfxElement,
  TextElement,
} from './schema';

const base = (box: Rect, name: string) => ({
  id: newId('element'),
  name,
  x: box.x,
  y: box.y,
  width: box.width,
  height: box.height,
  rotation: 0,
  opacity: 1,
  visible: true,
  locked: false,
  zLayer: 'above' as const,
});

const SHAPE_NAMES: Record<ShapeKind, string> = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  star: 'Burst',
  path: 'Path',
};

export function createShapeElement(
  box: Rect,
  shape: ShapeKind = 'rect',
  overrides: Partial<ShapeElement> = {},
): ShapeElement {
  return {
    ...base(box, SHAPE_NAMES[shape]),
    type: 'shape',
    shape,
    points: [],
    fill: { type: 'color', color: '#ffffff' },
    stroke: { color: '#17161c', width: 0.5, dash: [] },
    cornerRadius: 0,
    actsAsPanel: false,
    curves: [],
    closed: true,
    blendMode: 'normal',
    shadow: null,
    knockout: false,
    ...overrides,
  };
}

/** A floating image showing all of `asset` in `box`. */
export function createImageElement(
  box: Rect,
  asset: Pick<AssetRef, 'id' | 'name'>,
  overrides: Partial<ImageElement> = {},
): ImageElement {
  return {
    ...base(box, asset.name || 'Image'),
    type: 'image',
    image: createImageFill(asset.id),
    lockAspect: true,
    mask: null,
    ...overrides,
  };
}

export function createTextElement(
  box: Rect,
  text: string,
  overrides: Partial<TextElement> = {},
): TextElement {
  return {
    // Unnamed: the layers panel shows the text itself.
    ...base(box, ''),
    type: 'text',
    text,
    style: cloneTextStyle(DEFAULT_TEXT_STYLE),
    fill: { type: 'none' },
    autoFit: 'none',
    containment: 'float',
    ...overrides,
  };
}

/** Default outline look per balloon kind. */
export function defaultBalloonLook(kind: BalloonKind): BalloonLook {
  switch (kind) {
    case 'thought':
      return { points: 11, depth: 0.5, jitter: 0.35 };
    case 'shout':
      return { points: 16, depth: 0.55, jitter: 0.45 };
    case 'electronic':
      return { points: 18, depth: 0.35, jitter: 0 };
    default:
      return { points: 12, depth: 0.5, jitter: 0 };
  }
}

/** Kinds that point at a speaker (captions and narration boxes do not). */
export function balloonHasTails(kind: BalloonKind): boolean {
  return kind !== 'caption' && kind !== 'narration';
}

export function createBalloonElement(
  box: Rect,
  text: string,
  kind: BalloonKind = 'speech',
  overrides: Partial<BalloonElement> = {},
): BalloonElement {
  const tails = balloonHasTails(kind)
    ? [
        {
          tip: { x: box.x + box.width * 0.3, y: box.y + box.height + Math.max(8, box.height * 0.6) },
          baseWidth: kind === 'thought' ? 4 : 6,
          bend: kind === 'thought' ? 0 : 0.25,
        },
      ]
    : [];
  return {
    ...base(box, ''),
    type: 'balloon',
    kind,
    text,
    style: cloneTextStyle(DEFAULT_TEXT_STYLE),
    fill: { type: 'color', color: '#ffffff' },
    stroke: { color: '#17161c', width: 0.4, dash: kind === 'whisper' ? [1.2, 0.8] : [] },
    padding: kind === 'caption' || kind === 'narration' ? 2 : 2.5,
    autoSize: true,
    aspect: kind === 'caption' || kind === 'narration' ? 3 : 1.6,
    look: defaultBalloonLook(kind),
    shadow: null,
    link: null,
    tails,
    containment: 'float',
    ...overrides,
  };
}

/** A sound-effect word: bold letters, a dark outline, no warp yet. */
export function createSfxElement(box: Rect, text: string, overrides: Partial<SfxElement> = {}): SfxElement {
  return {
    ...base(box, ''),
    type: 'sfx',
    text,
    fontFamily: 'Bangers',
    fontWeight: 400,
    italic: false,
    letterSpacing: 0.02,
    warp: { kind: 'none', amount: 0.5 },
    stretch: false,
    path: null,
    jitter: { rotation: 0, scale: 0, seed: 1 },
    fill: {
      type: 'gradient',
      ...createGradient('#ffe14a', '#ff7a1a'),
    },
    outlines: [{ color: '#17161c', width: 0.8 }],
    extrude: null,
    shadow: null,
    ...overrides,
  };
}

/** The box that holds these elements (their unrotated boxes, in the group's frame). */
export function childrenBox(children: readonly Element[]): Rect {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const c of children) {
    x1 = Math.min(x1, c.x);
    y1 = Math.min(y1, c.y);
    x2 = Math.max(x2, c.x + c.width);
    y2 = Math.max(y2, c.y + c.height);
  }
  return children.length
    ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
    : { x: 0, y: 0, width: 0, height: 0 };
}

/**
 * Updates every unrotated group's box to fit its children (deepest first) and
 * removes groups left empty. Rotated groups keep their box so they do not jump.
 */
export function refitGroups(elements: Element[]): void {
  for (let i = elements.length - 1; i >= 0; i--) {
    const e = elements[i]!;
    if (e.type !== 'group') continue;
    refitGroups(e.children);
    if (!e.children.length) {
      elements.splice(i, 1);
      continue;
    }
    if (e.rotation % 360 === 0) Object.assign(e, childrenBox(e.children));
  }
}

/** Every element at any depth, parents before children, in document (bottom-to-top) order. */
export function flattenElements(elements: readonly Element[]): Element[] {
  return elements.flatMap((e) => [e, ...(e.type === 'group' ? flattenElements(e.children) : [])]);
}

export function createGroupElement(children: Element[], overrides: Partial<GroupElement> = {}): GroupElement {
  const box = childrenBox(children);
  return {
    ...base(box, 'Group'),
    zLayer: children[0]?.zLayer ?? 'above',
    type: 'group',
    children,
    ...overrides,
  };
}

/** Finds an element at any depth; returns the array that holds it. */
export function findElement(
  elements: Element[],
  id: string,
): { element: Element; parent: Element[]; index: number; group?: GroupElement } | undefined {
  for (let i = 0; i < elements.length; i++) {
    const e = elements[i]!;
    if (e.id === id) return { element: e, parent: elements, index: i };
    if (e.type === 'group') {
      const found = findElement(e.children, id);
      if (found) return { ...found, group: found.group ?? e };
    }
  }
  return undefined;
}

/** Every element id at any depth. */
export function allElementIds(elements: readonly Element[]): string[] {
  return elements.flatMap((e) => [e.id, ...(e.type === 'group' ? allElementIds(e.children) : [])]);
}

const FX_NAMES: Record<FxEffect['kind'], string> = {
  focus: 'Focus lines',
  speed: 'Speed lines',
  texture: 'Paper texture',
};

/** A comic effect (focus or speed lines, or a paper texture) filling `box`. */
export function createFxElement(box: Rect, effect: FxEffect, overrides: Partial<FxElement> = {}): FxElement {
  return {
    ...base(box, FX_NAMES[effect.kind]),
    type: 'fx',
    effect,
    color: '#17161c',
    blendMode: effect.kind === 'texture' ? 'multiply' : 'normal',
    clipPanelId: null,
    ...overrides,
  };
}
