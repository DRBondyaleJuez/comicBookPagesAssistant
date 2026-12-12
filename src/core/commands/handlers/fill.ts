import { z } from 'zod';
import type { Draft } from 'immer';
import {
  ElementIdSchema,
  FillSchema,
  GradientIdSchema,
  PageIdSchema,
  PanelIdSchema,
  SavedGradientSchema,
  findElement,
  type Element,
  type Fill,
  type GradientId,
  type Page,
  type Project,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

/** Anything with a background: the page, a panel, or a shape, text box, balloon or SFX. */
export const FillTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('background') }),
  z.object({ kind: z.literal('panel'), id: PanelIdSchema }),
  z.object({ kind: z.literal('element'), id: ElementIdSchema }),
]);
export type FillTarget = z.infer<typeof FillTargetSchema>;

const copy = (fill: Fill): Fill => JSON.parse(JSON.stringify(fill)) as Fill;

function fillTarget(page: Draft<Page>, target: FillTarget, fill: Fill) {
  if (target.kind === 'background') {
    page.background = copy(fill);
    return;
  }
  if (target.kind === 'panel') {
    const panel = page.layout.panels.find((p) => p.id === target.id);
    if (!panel) throw new CommandError('not-found', `Panel ${target.id} does not exist`);
    panel.fill = copy(fill);
    return;
  }
  const e = findElement(page.elements as Element[], target.id)?.element;
  if (!e) throw new CommandError('not-found', `Element ${target.id} does not exist`);
  if (e.type === 'shape' || e.type === 'balloon' || e.type === 'text') {
    e.fill = copy(fill);
    return;
  }
  if (e.type === 'sfx') {
    if (fill.type !== 'color' && fill.type !== 'gradient') {
      throw new CommandError(
        'unsupported-fill',
        'SFX letters take a color or a gradient',
        'Use sfx.update with a "pattern" fill to tile an image across the letters.',
      );
    }
    e.fill = copy(fill) as typeof fill;
    return;
  }
  throw new CommandError('no-fill', `Element ${target.id} (${e.type}) has no background to fill`);
}

/** Sets the same background on any mix of the page, panels and elements. */
export const setFill = defineCommand({
  type: 'fill.set',
  payload: z.object({
    pageId: PageIdSchema,
    targets: z.array(FillTargetSchema).min(1),
    fill: FillSchema,
    /** Drags and sliders: one undo step. */
    merge: z.string().optional(),
  }),
  label: ({ targets, fill }) =>
    targets.every((t) => t.kind === 'background')
      ? 'Change background'
      : fill.type === 'none'
        ? 'Remove fill'
        : fill.type === 'gradient'
          ? 'Change gradient'
          : 'Change fill',
  mergeKey: (p) => (p.merge ? `fill.set:${p.merge}` : undefined),
  apply: (draft, { pageId, targets, fill }) => {
    if (fill.type === 'image' && !draft.assets[fill.image.assetId]) {
      throw new CommandError('not-found', `Asset ${fill.image.assetId} does not exist`);
    }
    const page = requirePage(draft, pageId);
    for (const target of targets) fillTarget(page, target, fill);
  },
});

function requireGradient(draft: Draft<Project>, id: GradientId) {
  const saved = draft.gradients.find((g) => g.id === id);
  if (!saved) throw new CommandError('not-found', `Gradient ${id} does not exist`);
  return saved;
}

function requireFreeName(draft: Draft<Project>, name: string, except?: GradientId) {
  const key = name.trim().toLowerCase();
  if (draft.gradients.some((g) => g.id !== except && g.name.toLowerCase() === key)) {
    throw new CommandError('duplicate-name', `There is already a gradient called "${name.trim()}"`);
  }
}

/** Saves a gradient in the project, to use again from the fill picker. */
export const addGradient = defineCommand({
  type: 'gradient.add',
  payload: z.object({ gradient: SavedGradientSchema }),
  label: (p) => `Save gradient "${p.gradient.name}"`,
  apply: (draft, { gradient }) => {
    if (draft.gradients.some((g) => g.id === gradient.id)) {
      throw new CommandError('duplicate', `Gradient ${gradient.id} already exists`);
    }
    requireFreeName(draft, gradient.name);
    draft.gradients.push(gradient);
    return { id: gradient.id };
  },
});

export const renameGradient = defineCommand({
  type: 'gradient.rename',
  payload: z.object({ id: GradientIdSchema, name: SavedGradientSchema.shape.name }),
  label: () => 'Rename gradient',
  apply: (draft, { id, name }) => {
    const saved = requireGradient(draft, id);
    requireFreeName(draft, name, id);
    saved.name = name;
  },
});

/** Removes a saved gradient; fills that used it keep their own copy. */
export const removeGradient = defineCommand({
  type: 'gradient.remove',
  payload: z.object({ id: GradientIdSchema }),
  label: () => 'Delete gradient',
  apply: (draft, { id }) => {
    requireGradient(draft, id);
    draft.gradients = draft.gradients.filter((g) => g.id !== id);
  },
});

export const fillCommands = [setFill, addGradient, renameGradient, removeGradient];
