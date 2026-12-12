import { z } from 'zod';
import { getCommand, listCommandTypes } from '../../commands';
import { assetUsage } from '../../assets';
import { ADJUSTMENT_DEFS } from '../../imaging';
import { builtinTemplates } from '../../layout';
import { pageReading } from '../../lettering';
import { decompilePage } from '../../spec';
import {
  AssetIdSchema,
  BalloonKindSchema,
  flattenElements,
  liveArea,
  orderedPageIds,
  pageNumber,
} from '../../model';
import { describeElement, describeLayout, describePage, outline, roundRect } from '../describe';
import { ApiError } from '../errors';
import { pageId, panelId } from '../fields';
import { requirePage } from '../resolve';
import { query } from '../types';

const none = z.strictObject({});

export const queries = {
  getProject: query({
    summary:
      'The open project’s outline: chapters and pages in order with ids, titles, status and counts. Start here.',
    returns:
      '{ id, name, pageSize, readingDirection, images, chapters: [{ id, title, pages: [{ id, number, … }] }] }',
    input: none,
    run: ({ project }) => outline(project),
  }),

  getSettings: query({
    summary: 'Page size, bleed, padding, gutter, resolution and reading direction. Lengths are mm.',
    returns: 'The project settings plus liveArea, the rectangle panels live in.',
    input: none,
    run: ({ project }) => ({ ...project.settings, liveArea: roundRect(liveArea(project.settings)) }),
  }),

  getPage: query({
    summary:
      'One page: its story notes, tags, panels, dividers and elements. "full" returns the raw document data with every style.',
    returns: 'A page description, or the raw page with detail "full".',
    input: z.strictObject({
      pageId,
      detail: z.enum(['summary', 'full']).default('summary'),
    }),
    run: ({ project }, input) => {
      const page = requirePage(project, input.pageId);
      return input.detail === 'full' ? page : describePage(project, page);
    },
  }),

  describeLayout: query({
    summary:
      'A page’s panels in reading order (id, polygon in mm, what they show, their balloons) and the dividers between them.',
    returns:
      '{ trim, liveArea, gutter, panels: [{ id, number, bounds, polygon, fill, lettering }], dividers: [{ id, from, to }] }',
    input: z.strictObject({ pageId }),
    run: ({ project }, input) => describeLayout(project, input.pageId),
  }),

  getPageSpec: query({
    summary:
      'A page as a short spec: its panels, descriptions, images and lettering without ids or coordinates. Change it and give it to applyPageSpec. It leaves out styling, exact places of lettering and other elements.',
    returns: '{ pageId, spec }',
    input: z.strictObject({ pageId }),
    run: ({ project }, input) => ({
      pageId: input.pageId,
      spec: decompilePage(requirePage(project, input.pageId), project),
    }),
  }),

  findElements: query({
    summary: 'Finds elements (balloons, text, shapes, images, SFX, effects, groups) by type, words or place.',
    returns: '{ total, elements: [{ pageId, page, id, type, text, x, y, width, height, … }] }',
    input: z.strictObject({
      pageId: pageId.optional().describe('Only this page; otherwise the whole project.'),
      panelId: panelId.optional().describe('Only lettering read in this panel.'),
      type: z.enum(['shape', 'image', 'text', 'balloon', 'sfx', 'fx', 'group']).optional(),
      kind: BalloonKindSchema.optional().describe('Only balloons of this kind.'),
      text: z.string().optional().describe('Words the text contains (upper and lower case match).'),
      speaker: z.string().optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
    run: ({ project }, f) => {
      const ids = f.pageId ? [requirePage(project, f.pageId).id] : orderedPageIds(project);
      const has = (hay: string | undefined, needle: string | undefined) =>
        needle === undefined || !!hay?.toLowerCase().includes(needle.toLowerCase());
      const found = ids.flatMap((id) => {
        const page = project.pages[id]!;
        const { panelOf } = pageReading(page, project.settings);
        return flattenElements(page.elements)
          .filter(
            (e) =>
              (!f.type || e.type === f.type) &&
              (!f.kind || (e.type === 'balloon' && e.kind === f.kind)) &&
              (!f.panelId || panelOf.get(e.id) === f.panelId) &&
              has('text' in e ? e.text : undefined, f.text) &&
              has(e.type === 'balloon' ? e.speaker : undefined, f.speaker),
          )
          .map((e) => ({
            pageId: id,
            page: pageNumber(project, id),
            ...describeElement(project, e, panelOf.get(e.id)),
          }));
      });
      return { total: found.length, elements: found.slice(0, f.limit) };
    },
  }),

  getSelection: query({
    summary: 'What the person has selected in the editor, and the page they are looking at.',
    returns: '{ pageId, panelIds, dividerIds, elementIds }',
    input: none,
    run: ({ host }) => {
      if (!host.selection) {
        throw new ApiError('unavailable', 'There is no editor here, so nothing is selected');
      }
      return host.selection();
    },
  }),

  listAssets: query({
    summary: 'The images in the project’s library and how often each is used.',
    returns: '[{ id, name, width, height, mime, bytes, hasAlpha, uses }]',
    input: none,
    run: ({ project }) => {
      const usage = assetUsage(project);
      return Object.values(project.assets).map((a) => ({
        id: a.id,
        name: a.name,
        width: a.width,
        height: a.height,
        mime: a.mime,
        bytes: a.bytes,
        hasAlpha: a.hasAlpha,
        uses: usage.get(a.id)?.length ?? 0,
      }));
    },
  }),

  listTemplates: query({
    summary: 'Every layout template: the built-in ones and those saved in the project.',
    returns: '[{ id, name, category, panels }]',
    input: none,
    run: ({ project }) =>
      [...builtinTemplates(), ...project.templates].map((t) => ({
        id: t.id,
        name: t.name,
        category: t.category,
        panels: t.layout.panels.length,
      })),
  }),

  listAdjustments: query({
    summary: 'The image adjustments addAdjustment takes, with their parameters and ranges.',
    returns: '[{ type, label, params: [{ key, kind, default, min, max, options }] }]',
    input: none,
    run: () =>
      Object.values(ADJUSTMENT_DEFS).map((d) => ({
        type: d.type,
        label: d.label,
        params: d.params.map((p) => ({
          key: p.key,
          kind: p.kind,
          default: p.default,
          ...(p.kind === 'number' ? { min: p.min, max: p.max } : {}),
          ...(p.kind === 'choice' ? { options: p.options.map((o) => o.value) } : {}),
          ...(p.kind === 'keys' ? { max: p.max } : {}),
        })),
      })),
  }),

  getAsset: query({
    summary: 'One library image’s details, including its content hash.',
    returns: '{ id, hash, name, mime, bytes, width, height, hasAlpha, createdAt }',
    input: z.strictObject({ assetId: AssetIdSchema }),
    run: ({ project }, input) => {
      const asset = project.assets[input.assetId];
      if (!asset)
        throw new ApiError(
          'not-found',
          `Image ${input.assetId} does not exist`,
          'listAssets shows them all.',
        );
      return asset;
    },
  }),

  describeCommand: query({
    summary:
      'The low-level commands runCommand takes. Without a type it lists them; with one it returns the JSON Schema of its payload.',
    returns: '{ types } or { type, payload }',
    input: z.strictObject({ type: z.string().optional() }),
    run: (_ctx, input) =>
      input.type
        ? {
            type: input.type,
            payload: z.toJSONSchema(getCommand(input.type).payload, { unrepresentable: 'any', io: 'input' }),
          }
        : { types: listCommandTypes() },
  }),
};
