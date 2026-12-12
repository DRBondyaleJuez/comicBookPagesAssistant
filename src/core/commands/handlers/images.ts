import { z } from 'zod';
import type { Draft } from 'immer';
import { boundingBox, breakOutMask, fillForPlacement, floatingImagePlacement } from '../../geometry';
import { adjustmentIssue } from '../../imaging';
import { computePanels } from '../../layout';
import {
  AdjustmentSchema,
  BlendModeSchema,
  ElementIdSchema,
  FillSchema,
  ImageFadeSchema,
  ImageFillSchema,
  ImageMaskSchema,
  ImageTargetSchema,
  PageIdSchema,
  PanelIdSchema,
  findElement,
  type Element,
  type Fill,
  type ImageElement,
  type ImageFill,
  type ImageTarget,
  type LayoutGraph,
  type Page,
  type PageId,
  type Project,
  type ProjectSettings,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

/** What a target shows when its image is removed (floating images are deleted instead). */
const CLEARED: Record<Exclude<ImageTarget['kind'], 'image'>, Fill> = {
  panel: { type: 'none' },
  shape: { type: 'none' },
  background: { type: 'color', color: '#ffffff' },
};

/** The object holding a target's fill. */
function fillHolder(page: Draft<Page>, target: ImageTarget): { fill: Fill } {
  if (target.kind === 'background') {
    return {
      get fill() {
        return page.background as Fill;
      },
      set fill(f: Fill) {
        page.background = f;
      },
    };
  }
  if (target.kind === 'panel') {
    const panel = page.layout.panels.find((p) => p.id === target.id);
    if (!panel) throw new CommandError('not-found', `Panel ${target.id} does not exist`);
    return panel as { fill: Fill };
  }
  const found = findElement(page.elements as Element[], target.id)?.element;
  if (!found) throw new CommandError('not-found', `Element ${target.id} does not exist`);
  if (target.kind === 'image') {
    if (found.type !== 'image') throw new CommandError('not-image', `Element ${target.id} is not an image`);
    const image = found as Draft<ImageElement>;
    return {
      get fill(): Fill {
        return { type: 'image', image: image.image as ImageFill };
      },
      set fill(f: Fill) {
        if (f.type !== 'image') {
          throw new CommandError('not-removable', 'Delete a floating image instead of removing its image');
        }
        image.image = f.image;
      },
    };
  }
  if (found.type !== 'shape') throw new CommandError('not-shape', `Element ${target.id} is not a shape`);
  return found as { fill: Fill };
}

function requireAsset(draft: Draft<Project>, image: ImageFill) {
  if (!draft.assets[image.assetId])
    throw new CommandError('not-found', `Asset ${image.assetId} does not exist`);
}

function setImage(draft: Draft<Project>, pageId: PageId, target: ImageTarget, image: ImageFill | null) {
  const page = requirePage(draft, pageId);
  if (image) requireAsset(draft, image);
  if (!image && target.kind === 'image') {
    throw new CommandError('not-removable', 'Delete a floating image instead of removing its image');
  }
  fillHolder(page, target).fill = image
    ? { type: 'image', image }
    : CLEARED[target.kind as Exclude<ImageTarget['kind'], 'image'>];
}

/** Puts an image in a panel (or takes it out with null). */
export const setPanelImage = defineCommand({
  type: 'panel.setImage',
  payload: z.object({ pageId: PageIdSchema, panelId: PanelIdSchema, image: ImageFillSchema.nullable() }),
  label: (p) => (p.image ? 'Place image' : 'Remove image'),
  apply: (draft, { pageId, panelId, image }) =>
    setImage(draft, pageId, { kind: 'panel', id: panelId }, image),
});

/** Puts an image in a panel, a frame shape or the page background (or takes it out with null). */
export const setImageFill = defineCommand({
  type: 'image.setFill',
  payload: z.object({ pageId: PageIdSchema, target: ImageTargetSchema, image: ImageFillSchema.nullable() }),
  label: (p) =>
    p.image
      ? p.target.kind === 'background'
        ? 'Set background image'
        : 'Place image'
      : p.target.kind === 'background'
        ? 'Remove background image'
        : 'Remove image',
  apply: (draft, { pageId, target, image }) => setImage(draft, pageId, target, image),
});

/** Adjusts the framing or look of a target's image. */
export const updateImageFill = defineCommand({
  type: 'image.updateFill',
  payload: z.object({
    pageId: PageIdSchema,
    target: ImageTargetSchema,
    patch: ImageFillSchema.pick({
      offsetX: true,
      offsetY: true,
      scale: true,
      rotation: true,
      flipX: true,
      flipY: true,
      opacity: true,
      blendMode: true,
    })
      .partial()
      /** A transparency gradient, or null to remove it. */
      .extend({ fade: ImageFadeSchema.nullable().optional() }),
    /** A crop session or a slider drag: one undo step. */
    merge: z.string().optional(),
    label: z.string().optional(),
  }),
  label: (p) => p.label ?? 'Adjust image',
  mergeKey: (p) => (p.merge ? `image.updateFill:${p.merge}` : undefined),
  apply: (draft, { pageId, target, patch }) => {
    const holder = fillHolder(requirePage(draft, pageId), target);
    if (holder.fill.type !== 'image') throw new CommandError('no-image', 'There is no image to adjust');
    const { fade, ...rest } = patch;
    Object.assign(holder.fill.image, rest);
    if (fade === null) delete holder.fill.image.fade;
    else if (fade) holder.fill.image.fade = fade;
  },
});

/** Replaces the adjustment stack of a target's image (filters never touch the asset itself). */
export const setImageAdjustments = defineCommand({
  type: 'image.setAdjustments',
  payload: z.object({
    pageId: PageIdSchema,
    target: ImageTargetSchema,
    adjustments: z.array(AdjustmentSchema),
    /** Slider drags: one undo step. */
    merge: z.string().optional(),
    label: z.string().optional(),
  }),
  label: (p) => p.label ?? 'Adjust image',
  mergeKey: (p) => (p.merge ? `image.setAdjustments:${p.merge}` : undefined),
  apply: (draft, { pageId, target, adjustments }) => {
    for (const adj of adjustments) {
      const issue = adjustmentIssue(adj);
      if (issue) throw new CommandError('invalid-adjustment', issue);
    }
    const holder = fillHolder(requirePage(draft, pageId), target);
    if (holder.fill.type !== 'image') throw new CommandError('no-image', 'There is no image to adjust');
    holder.fill.image.adjustments = adjustments;
  },
});

/** Swaps the images (and fills) of two panels. */
export const swapPanelImages = defineCommand({
  type: 'panel.swapImages',
  payload: z.object({ pageId: PageIdSchema, a: PanelIdSchema, b: PanelIdSchema }),
  label: () => 'Swap images',
  apply: (draft, { pageId, a, b }) => {
    const page = requirePage(draft, pageId);
    const pa = fillHolder(page, { kind: 'panel', id: a });
    const pb = fillHolder(page, { kind: 'panel', id: b });
    if (a === b) throw new CommandError('same-panel', 'Pick two different panels');
    const fa = JSON.parse(JSON.stringify(pa.fill)) as Fill;
    pa.fill = JSON.parse(JSON.stringify(pb.fill)) as Fill;
    pb.fill = fa;
  },
});

/** Sets a page's background to a color, gradient or image (none counts as white paper). */
export const setPageBackground = defineCommand({
  type: 'page.setBackground',
  payload: z.object({ pageId: PageIdSchema, background: FillSchema, merge: z.string().optional() }),
  label: () => 'Change background',
  mergeKey: (p) => (p.merge ? `page.setBackground:${p.merge}` : undefined),
  apply: (draft, { pageId, background }) => {
    if (background.type === 'image') requireAsset(draft, background.image);
    requirePage(draft, pageId).background = background;
  },
});

function requireImageElement(page: Draft<Page>, id: string): Draft<ImageElement> {
  const found = findElement(page.elements as Element[], id)?.element;
  if (!found) throw new CommandError('not-found', `Element ${id} does not exist`);
  if (found.type !== 'image') throw new CommandError('not-image', `Element ${id} is not an image`);
  return found as Draft<ImageElement>;
}

/** Flips, blends, aspect lock and masks of floating images (opacity is element.update's). */
export const updateImageElements = defineCommand({
  type: 'image.update',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    patch: z.object({
      flipX: z.boolean().optional(),
      flipY: z.boolean().optional(),
      blendMode: BlendModeSchema.optional(),
      lockAspect: z.boolean().optional(),
      mask: ImageMaskSchema.nullable().optional(),
    }),
    merge: z.string().optional(),
  }),
  label: (p) =>
    p.patch.mask !== undefined
      ? p.patch.mask
        ? 'Edit mask'
        : 'Remove mask'
      : p.patch.flipX !== undefined || p.patch.flipY !== undefined
        ? 'Flip image'
        : 'Style image',
  mergeKey: (p) => (p.merge ? `image.update:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, patch }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) {
      const e = requireImageElement(page, id);
      const { flipX, flipY, blendMode, lockAspect, mask } = patch;
      if (flipX !== undefined) e.image.flipX = flipX;
      if (flipY !== undefined) e.image.flipY = flipY;
      if (blendMode !== undefined) e.image.blendMode = blendMode;
      if (lockAspect !== undefined) e.lockAspect = lockAspect;
      if (mask !== undefined) e.mask = mask;
    }
  },
});

/**
 * Makes a floating image break out of a panel: the panel gets the same image
 * as its (clipped) fill, lined up exactly, and the floating copy is masked so
 * only the panel area and what lies beyond one panel edge stay visible.
 */
export const breakOutOfPanel = defineCommand({
  type: 'image.breakOut',
  payload: z.object({
    pageId: PageIdSchema,
    elementId: ElementIdSchema,
    panelId: PanelIdSchema,
    /** Which panel edge the image spills over: its top ('above') or bottom ('below'). */
    side: z.enum(['above', 'below']).optional(),
  }),
  label: () => 'Break out of panel',
  apply: (draft, { pageId, elementId, panelId, side = 'above' }) => {
    const page = requirePage(draft, pageId);
    const e = requireImageElement(page, elementId);
    const asset = draft.assets[e.image.assetId];
    if (!asset) throw new CommandError('not-found', `Asset ${e.image.assetId} does not exist`);
    const shape = computePanels(page.layout as LayoutGraph, draft.settings as ProjectSettings).find(
      (p) => p.id === panelId,
    );
    if (!shape) throw new CommandError('not-found', `Panel ${panelId} does not exist`);
    const image = JSON.parse(JSON.stringify(e.image)) as ImageFill;
    const frame = boundingBox(shape.polygon);
    const fill = {
      ...image,
      ...fillForPlacement(asset, frame, floatingImagePlacement(e as ImageElement, asset)),
    };
    fillHolder(page, { kind: 'panel', id: panelId }).fill = { type: 'image', image: fill };
    e.mask = breakOutMask(e, shape.polygon, side);
    e.zLayer = 'above';
  },
});

export const imageCommands = [
  setImageAdjustments,
  updateImageElements,
  breakOutOfPanel,
  setPanelImage,
  setImageFill,
  updateImageFill,
  swapPanelImages,
  setPageBackground,
];
