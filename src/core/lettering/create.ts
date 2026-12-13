/** New lettering sized around its words and put in a free spot: what scripts and page specs add. */
import { newBalloon } from '../balloons/defaults';
import {
  cloneTextStyle,
  createTextElement,
  type BalloonElement,
  type BalloonKind,
  type Containment,
  type Point,
  type Project,
  type Rect,
  type SfxElement,
  type TextElement,
} from '../model';
import { newSfx } from '../sfx';
import { fitText } from '../text';
import { letteringArea, placeInPanel, type PanelPosition } from './place';

/** Where lettering goes: a panel's outline (null for a bare page) and the boxes already in it. */
export interface LetteringSite {
  polygon: readonly Point[] | null;
  taken: readonly Rect[];
}

/** A named position, or exact mm that replace it. */
export interface LetteringSpot {
  position: PanelPosition;
  x?: number | undefined;
  y?: number | undefined;
}

function spotFor(
  project: Project,
  site: LetteringSite,
  at: LetteringSpot,
  box: { width: number; height: number },
): Point {
  const spot = site.polygon
    ? placeInPanel(site.polygon, box, at.position, project.settings.readingDirection, site.taken)
    : { x: 0, y: 0 };
  return { x: at.x ?? spot.x, y: at.y ?? spot.y };
}

export interface TextOptions extends LetteringSpot {
  text: string;
  /** The text style to use; default: Dialogue. */
  style?: Project['textStyles'][number] | undefined;
  /** Wrap at this width, mm. */
  width?: number | undefined;
  containment?: Containment | undefined;
}

/** A text box that fits its words, wrapped at the panel's width if they are too long for it. */
export function buildText(project: Project, site: LetteringSite, options: TextOptions): TextElement {
  const def =
    options.style ??
    project.textStyles.find((s) => s.name.toLowerCase() === 'dialogue') ??
    project.textStyles[0];
  const e = createTextElement({ x: 0, y: 0, width: 1, height: 1 }, options.text, {
    ...(def ? { style: cloneTextStyle(def.style), styleId: def.id } : {}),
    containment: options.containment ?? project.containmentDefaults.text ?? 'float',
  });
  const line = fitText(e.text, e.style, { width: 1, height: 1 }, 'autoWidth');
  const room = site.polygon ? letteringArea(site.polygon).width : Infinity;
  const width = options.width ?? (line.width > room ? room : undefined);
  e.autoFit = width === undefined ? 'autoWidth' : 'growBox';
  const box = width === undefined ? line : fitText(e.text, e.style, { width, height: 1 }, 'growBox');
  Object.assign(e, { width: box.width, height: box.height }, spotFor(project, site, options, box));
  return e;
}

export interface BalloonOptions extends LetteringSpot {
  text: string;
  kind: BalloonKind;
  speaker?: string | undefined;
  containment?: Containment | undefined;
  /** What the tail points at, in mm; null for no tail. */
  tailTarget?: Point | null | undefined;
}

/** A balloon sized around its words. Its tail points down and to the side unless told otherwise. */
export function buildBalloon(project: Project, site: LetteringSite, options: BalloonOptions): BalloonElement {
  const e = newBalloon(project, options.kind, { x: 0, y: 0 }, options.text);
  Object.assign(e, spotFor(project, site, options, e));
  if (options.containment) e.containment = options.containment;
  if (options.speaker) e.speaker = options.speaker;
  if (options.tailTarget === null) e.tails = [];
  else if (e.tails.length) {
    const floor = site.polygon ? letteringArea(site.polygon) : null;
    const bottom = e.y + e.height;
    const rtl = project.settings.readingDirection === 'rtl';
    const tip = options.tailTarget ?? {
      x: e.x + e.width / 2 + (rtl ? 6 : -6),
      y: Math.max(bottom + 3, Math.min(bottom + 12, floor ? floor.y + floor.height : Infinity)),
    };
    e.tails = e.tails.map((t, i) => (i === 0 ? { ...t, tip } : t));
  }
  return e;
}

export interface SfxOptions extends LetteringSpot {
  text: string;
  /** Letter height in mm; default: about a third of the panel. */
  height?: number | undefined;
  rotation?: number | undefined;
  color?: string | undefined;
}

/** A sound effect that fits across its panel. */
export function buildSfx(project: Project, site: LetteringSite, options: SfxOptions): SfxElement {
  const area = site.polygon ? letteringArea(site.polygon) : null;
  const height = options.height ?? (area ? Math.min(22, area.height / 3) : 22);
  const e = newSfx({ x: 0, y: 0 }, options.text, height);
  if (area && options.height === undefined && e.width > area.width * 0.9) {
    const k = (area.width * 0.9) / e.width;
    e.width *= k;
    e.height *= k;
  }
  Object.assign(e, spotFor(project, site, options, e));
  e.rotation = options.rotation ?? 0;
  if (options.color) e.fill = { type: 'color', color: options.color };
  return e;
}
