import { z } from 'zod';
import type { Draft } from 'immer';
import {
  ElementIdSchema,
  PageIdSchema,
  ShadowSchema,
  SfxExtrudeSchema,
  SfxFillSchema,
  SfxJitterSchema,
  SfxOutlineSchema,
  SfxWarpSchema,
  findElement,
  refitGroups,
  type Element,
  type Page,
  type Shadow,
  type SfxElement,
} from '../../model';
import { sfxFromText, sfxPathFromShape } from '../../sfx';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

function requireIn(page: Draft<Page>, id: string) {
  const found = findElement(page.elements as Element[], id);
  if (!found) throw new CommandError('not-found', `Element ${id} is not on page ${page.id}`);
  return found as { element: Draft<Element>; parent: Draft<Element>[]; index: number };
}

function requireSfx(page: Draft<Page>, id: string): Draft<SfxElement> {
  const { element } = requireIn(page, id);
  if (element.type !== 'sfx') throw new CommandError('not-sfx', `Element ${id} is not SFX lettering`);
  return element;
}

const DEFAULT_SHADOW: Shadow = { color: '#000000', opacity: 0.4, blur: 1.5, offsetX: 1.2, offsetY: 1.2 };

export const SfxPatchSchema = z.object({
  text: z.string().max(200).optional(),
  fontFamily: z.string().min(1).optional(),
  fontWeight: z.number().int().min(100).max(900).optional(),
  italic: z.boolean().optional(),
  letterSpacing: z.number().min(-0.5).max(2).optional(),
  warp: SfxWarpSchema.partial().optional(),
  stretch: z.boolean().optional(),
  jitter: SfxJitterSchema.partial().optional(),
  fill: SfxFillSchema.optional(),
  outlines: z.array(SfxOutlineSchema).max(3).optional(),
  /** A partial extrude turns one on (filled from defaults); null removes it. */
  extrude: SfxExtrudeSchema.partial().nullable().optional(),
  shadow: ShadowSchema.partial().nullable().optional(),
  /** Where the text starts along its path (0..1). */
  pathStart: z.number().min(0).max(0.95).optional(),
});
export type SfxPatch = z.infer<typeof SfxPatchSchema>;

/** Changes the words, font, warp, jitter, fill, outlines, depth or shadow of SFX lettering. */
export const updateSfx = defineCommand({
  type: 'sfx.update',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    patch: SfxPatchSchema,
    merge: z.string().optional(),
  }),
  label: (p) => (p.patch.text !== undefined ? 'Edit SFX text' : 'Edit SFX'),
  mergeKey: (p) => (p.merge ? `sfx.update:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, patch }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) {
      const e = requireSfx(page, id);
      if (patch.text !== undefined) e.text = patch.text;
      if (patch.fontFamily) e.fontFamily = patch.fontFamily;
      if (patch.fontWeight !== undefined) e.fontWeight = patch.fontWeight;
      if (patch.italic !== undefined) e.italic = patch.italic;
      if (patch.letterSpacing !== undefined) e.letterSpacing = patch.letterSpacing;
      if (patch.warp) Object.assign(e.warp, patch.warp);
      if (patch.stretch !== undefined) e.stretch = patch.stretch;
      if (patch.jitter) Object.assign(e.jitter, patch.jitter);
      if (patch.fill) e.fill = patch.fill;
      if (patch.outlines) e.outlines = patch.outlines;
      if (patch.extrude === null) e.extrude = null;
      else if (patch.extrude) {
        e.extrude = { color: '#7a2a10', depth: 2, angle: 45, ...e.extrude, ...patch.extrude };
      }
      if (patch.shadow === null) e.shadow = null;
      else if (patch.shadow) e.shadow = { ...(e.shadow ?? DEFAULT_SHADOW), ...patch.shadow };
      if (patch.pathStart !== undefined && e.path) e.path.start = patch.pathStart;
    }
  },
});

/** Turns text boxes into SFX lettering in place (same id, box, words, font and colors). */
export const convertTextToSfx = defineCommand({
  type: 'text.toSfx',
  payload: z.object({ pageId: PageIdSchema, ids: z.array(ElementIdSchema).min(1) }),
  label: () => 'Convert to SFX',
  apply: (draft, { pageId, ids }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) {
      const { element, parent, index } = requireIn(page, id);
      if (element.type !== 'text') {
        throw new CommandError('not-text', `Element ${id} is not a text box`, 'Select a text box.');
      }
      parent[index] = sfxFromText(element) as Draft<Element>;
    }
  },
});

/**
 * Sets SFX lettering along a pen path: the SFX takes the path's place and
 * shape, and the path shape is removed.
 */
export const attachSfxPath = defineCommand({
  type: 'sfx.attachPath',
  payload: z.object({ pageId: PageIdSchema, id: ElementIdSchema, pathId: ElementIdSchema }),
  label: () => 'Put SFX on path',
  apply: (draft, { pageId, id, pathId }) => {
    const page = requirePage(draft, pageId);
    const e = requireSfx(page, id);
    const found = requireIn(page, pathId);
    const shape = found.element;
    if (shape.type !== 'shape' || shape.shape !== 'path' || shape.points.length < 2) {
      throw new CommandError(
        'not-path',
        `Element ${pathId} is not a pen path`,
        'Draw a path with the pen tool (P).',
      );
    }
    const { box, path } = sfxPathFromShape(shape, e.text);
    e.x = box.x;
    e.y = box.y;
    e.width = box.width;
    e.height = box.height;
    e.rotation = box.rotation;
    e.path = path;
    found.parent.splice(found.index, 1);
    refitGroups(page.elements as Element[]);
  },
});

/** Takes SFX lettering off its path; the letters go back on a straight line in the same box. */
export const detachSfxPath = defineCommand({
  type: 'sfx.detachPath',
  payload: z.object({ pageId: PageIdSchema, id: ElementIdSchema }),
  label: () => 'Take SFX off path',
  apply: (draft, { pageId, id }) => {
    requireSfx(requirePage(draft, pageId), id).path = null;
  },
});

export const sfxCommands = [updateSfx, convertTextToSfx, attachSfxPath, detachSfxPath];
