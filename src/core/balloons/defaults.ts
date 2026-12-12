import {
  cloneTextStyle,
  createBalloonElement,
  defaultBalloonLook,
  type BalloonElement,
  type BalloonKind,
  type BalloonStyle,
  type Project,
  type Rect,
} from '../model';
import { fitBalloonBox } from './fit';
import { builtInContainment } from './containment';

export const BALLOON_KINDS: readonly { kind: BalloonKind; label: string }[] = [
  { kind: 'speech', label: 'Speech' },
  { kind: 'speechRect', label: 'Rounded speech' },
  { kind: 'thought', label: 'Thought' },
  { kind: 'shout', label: 'Shout' },
  { kind: 'whisper', label: 'Whisper' },
  { kind: 'electronic', label: 'Electronic' },
  { kind: 'caption', label: 'Caption' },
  { kind: 'narration', label: 'Narration' },
];

export function balloonKindLabel(kind: BalloonKind): string {
  return BALLOON_KINDS.find((k) => k.kind === kind)?.label ?? kind;
}

/** The dash a kind draws its outline with (whispers are dashed). */
export function kindDash(kind: BalloonKind): number[] {
  return kind === 'whisper' ? [1.2, 0.8] : [];
}

/** A balloon's look, as saved for its kind with "Set as default". */
export function balloonStyleOf(e: BalloonElement): BalloonStyle {
  return {
    fill: structuredClone(e.fill),
    stroke: { ...e.stroke, dash: [...e.stroke.dash] },
    padding: e.padding,
    look: { ...e.look },
    shadow: e.shadow ? { ...e.shadow } : null,
    aspect: e.aspect,
    ...(e.styleId ? { textStyleId: e.styleId } : {}),
  };
}

/** The text style new balloons of a kind follow: the kind's default, else Caption or Dialogue. */
function textStyleFor(project: Pick<Project, 'textStyles' | 'balloonStyles'>, kind: BalloonKind) {
  const preferred = project.balloonStyles[kind]?.textStyleId;
  const byId = preferred ? project.textStyles.find((s) => s.id === preferred) : undefined;
  if (byId) return byId;
  const name = kind === 'caption' || kind === 'narration' ? 'caption' : 'dialogue';
  return (
    project.textStyles.find((s) => s.name.toLowerCase() === name) ??
    project.textStyles.find((s) => s.name.toLowerCase() === 'dialogue')
  );
}

/**
 * A new balloon of a kind, styled with the project's defaults. With a point
 * it is auto-sized around its text and centered there; with a box it keeps
 * that size.
 */
export function newBalloon(
  project: Pick<Project, 'textStyles' | 'balloonStyles' | 'containmentDefaults'>,
  kind: BalloonKind,
  at: { x: number; y: number } | Rect,
  text = '',
): BalloonElement {
  const sized = 'width' in at;
  const box = sized ? at : { x: at.x, y: at.y, width: 0, height: 0 };
  const e = createBalloonElement(box, text, kind, {
    autoSize: !sized,
    containment: project.containmentDefaults[kind] ?? builtInContainment(kind),
  });
  const saved = project.balloonStyles[kind];
  if (saved) {
    e.fill = structuredClone(saved.fill);
    e.stroke = { ...saved.stroke, dash: [...saved.stroke.dash] };
    e.padding = saved.padding;
    e.look = { ...saved.look };
    e.shadow = saved.shadow ? { ...saved.shadow } : null;
    e.aspect = saved.aspect;
  } else {
    e.look = defaultBalloonLook(kind);
  }
  const style = textStyleFor(project, kind);
  if (style) {
    e.style = cloneTextStyle(style.style);
    e.styleId = style.id;
  }
  if (!sized) Object.assign(e, fitBalloonBox(e));
  // Point the first tail down and to the left. A balloon placed with a click
  // grows around its text as it is typed, so its tail is measured from the
  // click rather than from the empty body.
  const tip = sized
    ? { x: e.x + e.width * 0.3, y: e.y + e.height + Math.max(8, e.height * 0.6) }
    : { x: at.x - 6, y: at.y + 24 };
  e.tails = e.tails.map((t, i) => (i === 0 ? { ...t, tip } : t));
  return e;
}
