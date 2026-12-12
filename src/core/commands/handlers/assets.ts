import { z } from 'zod';
import type { Draft } from 'immer';
import {
  AssetIdSchema,
  AssetRefSchema,
  refitGroups,
  type AssetId,
  type Element,
  type Fill,
  type Project,
} from '../../model';
import { CommandError, defineCommand } from '../types';

function requireAsset(draft: Draft<Project>, id: AssetId) {
  const asset = draft.assets[id];
  if (!asset) throw new CommandError('not-found', `Asset ${id} does not exist`);
  return asset;
}

export const addAssets = defineCommand({
  type: 'asset.add',
  payload: z.object({ assets: z.array(AssetRefSchema).min(1) }),
  label: (p) => (p.assets.length > 1 ? `Import ${p.assets.length} images` : 'Import image'),
  apply: (draft, { assets }) => {
    for (const asset of assets) {
      if (draft.assets[asset.id]) throw new CommandError('duplicate', `Asset ${asset.id} already exists`);
      draft.assets[asset.id] = asset;
    }
  },
});

export const renameAsset = defineCommand({
  type: 'asset.rename',
  payload: z.object({ id: AssetIdSchema, name: z.string().trim().min(1).max(200) }),
  label: () => 'Rename image',
  apply: (draft, { id, name }) => {
    requireAsset(draft, id).name = name;
  },
});

/**
 * Points an asset at new image data (a replacement file or a downscaled copy).
 * The id stays, so every panel and element using it shows the new image;
 * fills are stored relative to their frame, so the framing carries over.
 */
export const replaceAsset = defineCommand({
  type: 'asset.replace',
  payload: z.object({
    id: AssetIdSchema,
    data: AssetRefSchema.pick({
      hash: true,
      mime: true,
      bytes: true,
      width: true,
      height: true,
      hasAlpha: true,
    }),
    name: z.string().trim().min(1).max(200).optional(),
    reason: z.enum(['replace', 'downscale', 'convert']).optional(),
  }),
  label: (p) =>
    p.reason === 'downscale'
      ? 'Downscale image'
      : p.reason === 'convert'
        ? 'Convert image to JPG'
        : 'Replace image',
  apply: (draft, { id, data, name }) => {
    const asset = requireAsset(draft, id);
    Object.assign(asset, data);
    if (name) asset.name = name;
  },
});

const usesAny = (fill: Fill, ids: Set<string>) => fill.type === 'image' && ids.has(fill.image.assetId);

/** Drops image elements of removed assets and clears fills that show them. */
function stripElements(elements: Draft<Element>[], ids: Set<string>): Draft<Element>[] {
  const kept: Draft<Element>[] = [];
  for (const e of elements) {
    if (e.type === 'image' && ids.has(e.image.assetId)) continue;
    if (e.type === 'group') {
      e.children = stripElements(e.children, ids);
      if (!e.children.length) continue;
    } else if ((e.type === 'shape' || e.type === 'balloon' || e.type === 'text') && usesAny(e.fill, ids)) {
      e.fill = { type: 'none' };
    } else if (e.type === 'sfx' && e.fill.type === 'pattern' && ids.has(e.fill.assetId)) {
      e.fill = { type: 'color', color: '#ffe14a' };
    }
    kept.push(e);
  }
  return kept;
}

/** Deletes assets. Panels and shapes that showed them lose their image; image elements are removed. */
export const removeAssets = defineCommand({
  type: 'asset.remove',
  payload: z.object({ ids: z.array(AssetIdSchema).min(1) }),
  label: (p) => (p.ids.length > 1 ? `Delete ${p.ids.length} images` : 'Delete image'),
  apply: (draft, { ids }) => {
    for (const id of ids) requireAsset(draft, id);
    const set = new Set<string>(ids);
    for (const id of ids) delete draft.assets[id];
    for (const page of Object.values(draft.pages)) {
      if (usesAny(page.background, set)) page.background = { type: 'color', color: '#ffffff' };
      for (const panel of page.layout.panels) if (usesAny(panel.fill, set)) panel.fill = { type: 'none' };
      page.elements = stripElements(page.elements, set);
      refitGroups(page.elements as Element[]);
    }
  },
});

export const assetCommands = [addAssets, renameAsset, replaceAsset, removeAssets];
