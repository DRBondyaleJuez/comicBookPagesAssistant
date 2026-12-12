import { z } from 'zod';
import type { Draft } from 'immer';
import {
  BalloonKindSchema,
  BalloonLookSchema,
  BalloonStyleSchema,
  ElementIdSchema,
  FillSchema,
  PageIdSchema,
  ShadowSchema,
  StrokeSchema,
  TailSchema,
  balloonHasTails,
  defaultBalloonLook,
  findElement,
  refitGroups,
  type BalloonElement,
  type Element,
  type Shadow,
} from '../../model';
import { defaultTailTip, fitBalloonBox, kindDash } from '../../balloons';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';
import { refit, textRefitters } from './text';

// Auto-sized balloons wrap their body around their text whenever it changes.
textRefitters.push((e) => {
  if (e.type !== 'balloon' || !e.autoSize) return;
  const box = fitBalloonBox(e);
  e.x = box.x;
  e.y = box.y;
  e.width = box.width;
  e.height = box.height;
});

function requireBalloon(elements: Draft<Element>[], id: string): Draft<BalloonElement> {
  const found = findElement(elements as Element[], id);
  if (!found) throw new CommandError('not-found', `Element ${id} does not exist`);
  if (found.element.type !== 'balloon') {
    throw new CommandError('not-balloon', `Element ${id} is not a balloon`, 'Select a balloon.');
  }
  return found.element as Draft<BalloonElement>;
}

const DEFAULT_SHADOW: Shadow = { color: '#000000', opacity: 0.35, blur: 1.5, offsetX: 1, offsetY: 1 };

export const BalloonPatchSchema = z.object({
  kind: BalloonKindSchema.optional(),
  fill: FillSchema.optional(),
  stroke: StrokeSchema.partial().optional(),
  padding: z.number().finite().nonnegative().optional(),
  autoSize: z.boolean().optional(),
  aspect: z.number().min(0.25).max(6).optional(),
  look: BalloonLookSchema.partial().optional(),
  /** A partial shadow turns one on (filled from defaults); null removes it. */
  shadow: ShadowSchema.partial().nullable().optional(),
  speaker: z.string().max(200).nullable().optional(),
});
export type BalloonPatch = z.infer<typeof BalloonPatchSchema>;

/** Changes the kind, outline, fill, padding, sizing or look of balloons. */
export const updateBalloons = defineCommand({
  type: 'balloon.update',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    patch: BalloonPatchSchema,
    merge: z.string().optional(),
  }),
  label: (p) =>
    p.patch.kind
      ? 'Change balloon kind'
      : p.ids.length > 1
        ? `Edit ${p.ids.length} balloons`
        : 'Edit balloon',
  mergeKey: (p) => (p.merge ? `balloon.update:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, patch }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) {
      const e = requireBalloon(page.elements, id);
      if (patch.kind && patch.kind !== e.kind) {
        const wasDashed = e.stroke.dash.join() === kindDash(e.kind).join();
        e.kind = patch.kind;
        e.look = defaultBalloonLook(patch.kind);
        if (wasDashed) e.stroke.dash = kindDash(patch.kind);
        if (balloonHasTails(patch.kind) && !e.tails.length) {
          e.tails = [{ tip: defaultTailTip(e), baseWidth: patch.kind === 'thought' ? 4 : 6, bend: 0 }];
        }
      }
      if (patch.fill) e.fill = patch.fill;
      if (patch.stroke) Object.assign(e.stroke, patch.stroke);
      if (patch.padding !== undefined) e.padding = patch.padding;
      if (patch.autoSize !== undefined) e.autoSize = patch.autoSize;
      if (patch.aspect !== undefined) e.aspect = patch.aspect;
      if (patch.look) Object.assign(e.look, patch.look);
      if (patch.shadow === null) e.shadow = null;
      else if (patch.shadow) e.shadow = { ...(e.shadow ?? DEFAULT_SHADOW), ...patch.shadow };
      if (patch.speaker === null || patch.speaker === '') delete e.speaker;
      else if (patch.speaker !== undefined) e.speaker = patch.speaker;
      refit(e);
    }
    refitGroups(page.elements as Element[]);
  },
});

/** Replaces a balloon's tails (add, remove, move a tip, bend or widen one). */
export const setBalloonTails = defineCommand({
  type: 'balloon.setTails',
  payload: z.object({
    pageId: PageIdSchema,
    id: ElementIdSchema,
    tails: z.array(TailSchema).max(8),
    merge: z.string().optional(),
  }),
  label: () => 'Edit balloon tails',
  mergeKey: (p) => (p.merge ? `balloon.setTails:${p.id}:${p.merge}` : undefined),
  apply: (draft, { pageId, id, tails }) => {
    const e = requireBalloon(requirePage(draft, pageId).elements, id);
    if (!balloonHasTails(e.kind) && tails.length) {
      throw new CommandError('no-tails', `${e.kind} balloons have no tails`, 'Captions point at nobody.');
    }
    e.tails = tails;
  },
});

/** Joins a balloon to another on the same page with a narrow bridge, or unlinks it (to: null). */
export const linkBalloons = defineCommand({
  type: 'balloon.link',
  payload: z.object({
    pageId: PageIdSchema,
    id: ElementIdSchema,
    to: ElementIdSchema.nullable(),
    width: z.number().finite().positive().optional(),
  }),
  label: (p) => (p.to ? 'Link balloons' : 'Unlink balloon'),
  apply: (draft, { pageId, id, to, width }) => {
    const page = requirePage(draft, pageId);
    const e = requireBalloon(page.elements, id);
    if (!to) {
      e.link = null;
      return;
    }
    if (to === id) throw new CommandError('self-link', 'A balloon cannot link to itself');
    const other = requireBalloon(page.elements, to);
    // One bridge per pair: drop the other balloon's link back to this one.
    if (other.link?.to === id) other.link = null;
    e.link = { to, width: width ?? e.link?.width ?? 3 };
  },
});

/** Saves the look new balloons of a kind start with (null forgets it). */
export const setBalloonDefault = defineCommand({
  type: 'balloon.setDefault',
  payload: z.object({ kind: BalloonKindSchema, style: BalloonStyleSchema.nullable() }),
  label: () => 'Set balloon default',
  apply: (draft, { kind, style }) => {
    if (style) draft.balloonStyles[kind] = style;
    else delete draft.balloonStyles[kind];
  },
});

export const balloonCommands = [updateBalloons, setBalloonTails, linkBalloons, setBalloonDefault];
