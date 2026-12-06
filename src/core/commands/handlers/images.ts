import { z } from 'zod';
import type { Draft } from 'immer';
import {
  FillSchema,
  ImageFillSchema,
  ImageTargetSchema,
  PageIdSchema,
  PanelIdSchema,
  findElement,
  type Element,
  type Fill,
  type ImageFill,
  type ImageTarget,
  type Page,
  type PageId,
  type Project,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

/** What a target shows when its image is removed. */
const CLEARED: Record<ImageTarget['kind'], Fill> = {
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
  fillHolder(page, target).fill = image ? { type: 'image', image } : CLEARED[target.kind];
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
    }).partial(),
    /** A crop session or a slider drag: one undo step. */
    merge: z.string().optional(),
    label: z.string().optional(),
  }),
  label: (p) => p.label ?? 'Adjust image',
  mergeKey: (p) => (p.merge ? `image.updateFill:${p.merge}` : undefined),
  apply: (draft, { pageId, target, patch }) => {
    const holder = fillHolder(requirePage(draft, pageId), target);
    if (holder.fill.type !== 'image') throw new CommandError('no-image', 'There is no image to adjust');
    Object.assign(holder.fill.image, patch);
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

export const imageCommands = [
  setPanelImage,
  setImageFill,
  updateImageFill,
  swapPanelImages,
  setPageBackground,
];
