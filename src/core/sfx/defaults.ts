import {
  createSfxElement,
  type BezierHandles,
  type Point,
  type Rect,
  type SfxElement,
  type SfxPath,
  type SfxWarpKind,
  type ShapeElement,
  type TextElement,
} from '../model';
import { sfxPathLength } from './geometry';

export const SFX_WARPS: readonly { kind: SfxWarpKind; label: string }[] = [
  { kind: 'none', label: 'None' },
  { kind: 'arc', label: 'Arc' },
  { kind: 'bulge', label: 'Bulge' },
  { kind: 'wave', label: 'Wave' },
  { kind: 'rise', label: 'Rise' },
  { kind: 'perspective', label: 'Perspective' },
  { kind: 'shake', label: 'Shake' },
];

/** The font face an SFX is drawn with. */
export function sfxFace(e: Pick<SfxElement, 'fontFamily' | 'fontWeight' | 'italic'>) {
  return { family: e.fontFamily, weight: e.fontWeight, italic: e.italic };
}

/** A rough width / height of a word in a display font, before its outlines are known. */
export function sfxGuessAspect(text: string): number {
  const lines = text.split('\n');
  const longest = Math.max(1, ...lines.map((l) => Array.from(l).length));
  return (longest * 0.55) / (lines.length * 1.15);
}

/** A new SFX word whose box has roughly the word's proportions, `height` mm tall, centered on a point. */
export function newSfx(at: Point, text = 'BOOM!', height = 22): SfxElement {
  const width = height * sfxGuessAspect(text);
  return createSfxElement({ x: at.x - width / 2, y: at.y - height / 2, width, height }, text);
}

/** An SFX made from a text box: same place, words, font, color, outline and shadow. */
export function sfxFromText(t: TextElement): SfxElement {
  const box: Rect = { x: t.x, y: t.y, width: t.width, height: t.height };
  return createSfxElement(box, t.text.trim() || 'BOOM!', {
    id: t.id,
    name: t.name,
    rotation: t.rotation,
    opacity: t.opacity,
    visible: t.visible,
    locked: t.locked,
    zLayer: t.zLayer,
    fontFamily: t.style.fontFamily,
    fontWeight: t.style.fontWeight,
    italic: t.style.italic,
    letterSpacing: t.style.letterSpacing,
    fill: { type: 'color', color: t.style.color },
    outlines: t.style.outline.width > 0 ? [{ ...t.style.outline }] : [{ color: '#17161c', width: 0.8 }],
    shadow: t.style.shadow ? { ...t.style.shadow } : null,
  });
}

/**
 * The box and path an SFX gets when it is set along a pen path: the path's
 * box grown upward by about the letters' height (estimated from the text, as
 * the letters span the path) and a little downward, with the path normalized
 * to it.
 */
export function sfxPathFromShape(
  shape: Pick<ShapeElement, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'points' | 'curves'>,
  text: string,
): { box: Rect & { rotation: number }; path: SfxPath } {
  const raw: SfxPath = { points: shape.points, curves: shape.curves, start: 0 };
  const length = sfxPathLength(raw, shape.width, shape.height);
  const chars = Math.max(1, Array.from(text.replace(/\s*\n\s*/g, ' ')).length);
  const letter = length / (chars * 0.55);
  const above = letter * 0.85;
  const below = letter * 0.25;
  const box = {
    x: shape.x - below,
    y: shape.y - above,
    width: shape.width + below * 2,
    height: shape.height + above + below,
    rotation: shape.rotation,
  };
  const map = (q: Point): Point => ({
    x: (shape.x + q.x * shape.width - box.x) / box.width,
    y: (shape.y + q.y * shape.height - box.y) / box.height,
  });
  const curves: BezierHandles[] = shape.points.map((_, i) => {
    const c = shape.curves[i];
    return { in: c?.in ? map(c.in) : null, out: c?.out ? map(c.out) : null };
  });
  return { box, path: { points: shape.points.map(map), curves, start: 0 } };
}
