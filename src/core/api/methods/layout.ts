/** Panels and the dividers between them. */
import { z } from 'zod';
import {
  PanelPatchSchema,
  addDividerPath,
  applyLayoutTemplate,
  mergePanels as mergeCommand,
  moveDivider as moveDividerCommand,
  moveLayoutNodes,
  removeDividers as removeDividersCommand,
  replacePageContent,
  setLayoutGutter,
  splitPanel as splitCommand,
  splitPanelGrid,
  updatePanels as updatePanelsCommand,
} from '../../commands';
import { panelFace } from '../../layout';
import { dot, lineCrossings, perp } from '../../geometry/vec';
import { pageReading } from '../../lettering';
import { PageSpecSchema, SPEC_IMAGES, compilePageSpec } from '../../spec';
import { liveArea, type LayoutGraph, type PageId, type PanelId, type Point, type Project } from '../../model';
import { panelList } from '../describe';
import { ApiError } from '../errors';
import { dividerId, mm, nodeId, pageId, panelId, point } from '../fields';
import { pageOfDivider, pageOfNode, pageOfPanel, requirePage, resolveTemplate, samePage } from '../resolve';
import { action, type ActionContext } from '../types';

export const panelIdsInOrder = (project: Project, id: PageId): PanelId[] =>
  pageReading(project.pages[id]!, project.settings).panels.map((p) => p.id);

/** The panels a change added, in reading order, while `run` edits the page. */
function created(ctx: ActionContext, page: PageId, run: () => unknown): PanelId[] {
  const before = new Set(panelIdsInOrder(ctx.project, page));
  run();
  return panelIdsInOrder(ctx.project, page).filter((id) => !before.has(id));
}

const report = (project: Project, { pageId }: { pageId: PageId }) => ({ panels: panelList(project, pageId) });
const PANELS = 'and panels: the page’s panels in reading order with their bounds';

/** A cut at `angle` degrees that leaves `ratio` of the panel's depth before it. */
function cutLine(project: Project, page: PageId, panel: PanelId, angle: number, ratio: number) {
  const live = liveArea(project.settings);
  const face = panelFace(project.pages[page]!.layout as LayoutGraph, live, panel);
  if (!face) throw new ApiError('not-found', `Panel ${panel} has no shape to split`);
  const a = (angle * Math.PI) / 180;
  const dir: Point = { x: Math.cos(a), y: Math.sin(a) };
  // Measure across the cut, always from the top or the left.
  let across = perp(dir);
  if (across.y < -1e-9 || (Math.abs(across.y) <= 1e-9 && across.x < 0))
    across = { x: -across.x, y: -across.y };
  const depths = face.polygon.map((p) => dot(p, across));
  const at = Math.min(...depths) + (Math.max(...depths) - Math.min(...depths)) * ratio;
  const origin = { x: across.x * at, y: across.y * at };
  const hits = lineCrossings(face.polygon, origin, dir);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const span: [number, number] = [hits[i]!, hits[i + 1]!];
    if (!best || span[1] - span[0] > best[1] - best[0]) best = span;
  }
  if (!best)
    throw new ApiError('no-panel', 'The cut does not cross the panel', 'Try another ratio or angle.');
  const mid = (best[0] + best[1]) / 2;
  return { through: { x: origin.x + dir.x * mid, y: origin.y + dir.y * mid }, direction: dir };
}

export const layoutActions = {
  applyPageSpec: action({
    summary:
      'Makes a whole page from a short description: rows, a template or dividers, with each panel’s description, image and balloons. What the spec leaves out of a panel stays as the panel in that place had it. The best way to lay out and letter a page in one call.',
    returns: `{ pageId, created: [elementId, …] } ${PANELS}`,
    input: z.strictObject({ pageId, spec: PageSpecSchema }),
    images: SPEC_IMAGES.map((path) => `spec.${path}`),
    label: 'Apply page spec',
    run: (ctx, { pageId, spec }) => {
      const page = requirePage(ctx.project, pageId);
      const { layout, elements, created } = compilePageSpec(spec, ctx.project, page, (s) => ctx.image(s));
      ctx.tx.run(replacePageContent, { pageId, layout, elements });
      return { pageId, created };
    },
    report,
  }),

  applyTemplate: action({
    summary:
      'Lays pages out with a template. Images, notes and balloons move to the new panels in reading order; panel ids change.',
    returns: '{ template, pages: [{ pageId, panelIds }] }, panel ids in reading order',
    input: z.strictObject({
      pageIds: z.array(pageId).min(1),
      template: z.string().describe('A template’s id or name (see listTemplates).'),
    }),
    label: 'Apply layout template',
    run: (ctx, input) => {
      const template = resolveTemplate(ctx.project, input.template);
      ctx.tx.run(applyLayoutTemplate, {
        pageIds: input.pageIds,
        layout: template.layout,
        name: template.name,
      });
      return {
        template: template.name,
        pages: input.pageIds.map((id) => ({ pageId: id, panelIds: panelIdsInOrder(ctx.project, id) })),
      };
    },
  }),

  splitPanel: action({
    summary:
      'Cuts a panel in two, or into several even or uneven parts. The original panel keeps its id and one of the parts.',
    returns: `{ pageId, created } ${PANELS}`,
    input: z
      .strictObject({
        panelId,
        direction: z
          .enum(['horizontal', 'vertical'])
          .default('horizontal')
          .describe(
            'The direction of the cut: "horizontal" stacks the parts, "vertical" puts them side by side.',
          ),
        ratio: z
          .number()
          .min(0.02)
          .max(0.98)
          .optional()
          .describe('The first part’s share (top or left), 0 to 1. Default 0.5.'),
        ratios: z
          .array(z.number().positive().finite())
          .min(2)
          .max(24)
          .optional()
          .describe('Cut into several parts of these relative sizes, such as [1, 2, 1].'),
        angle: z
          .number()
          .min(-180)
          .max(180)
          .optional()
          .describe('A slanted cut: degrees clockwise from horizontal. Replaces direction.'),
      })
      .refine((v) => !(v.ratios && (v.ratio !== undefined || v.angle !== undefined)), {
        message: 'Give ratios, or ratio and angle, not both',
      }),
    label: 'Split panel',
    run: (ctx, input) => {
      const pageId = pageOfPanel(ctx.project, input.panelId);
      const ids = created(ctx, pageId, () => {
        if (input.ratios) {
          ctx.tx.run(splitPanelGrid, {
            pageId,
            panelId: input.panelId,
            axis: input.direction === 'horizontal' ? 'rows' : 'columns',
            ratios: input.ratios,
          });
          return;
        }
        const angle = input.angle ?? (input.direction === 'horizontal' ? 0 : 90);
        ctx.tx.run(splitCommand, {
          pageId,
          ...cutLine(ctx.project, pageId, input.panelId, angle, input.ratio ?? 0.5),
        });
      });
      return { pageId, created: ids };
    },
    report,
  }),

  addDivider: action({
    summary:
      'Draws a divider through points in mm. Its ends should touch the live area’s edge or another divider, or it will not split anything.',
    returns: `{ pageId, dividerIds, nodeIds, created } ${PANELS}`,
    input: z.strictObject({
      pageId,
      points: z.array(point).min(2).max(200),
      snap: z
        .number()
        .min(0)
        .max(50)
        .default(3)
        .describe('How near (mm) an end must be to an edge to attach to it.'),
    }),
    label: 'Draw divider',
    run: (ctx, { pageId, points, snap }) => {
      requirePage(ctx.project, pageId);
      let made: { nodeIds: string[]; edgeIds: string[] } = { nodeIds: [], edgeIds: [] };
      const ids = created(ctx, pageId, () => {
        made = ctx.tx.run(addDividerPath, { pageId, points, snap });
      });
      return { pageId, dividerIds: made.edgeIds, nodeIds: made.nodeIds, created: ids };
    },
    report,
  }),

  moveNode: action({
    summary:
      'Moves a divider’s end or corner. Ends on the live area’s edge or on another divider slide along it.',
    returns: `{ pageId } ${PANELS}`,
    input: z.strictObject({ nodeId, x: mm, y: mm }),
    label: 'Move node',
    run: (ctx, { nodeId, x, y }) => {
      const pageId = pageOfNode(ctx.project, nodeId);
      ctx.tx.run(moveLayoutNodes, { pageId, moves: [{ nodeId, x, y }] });
      return { pageId };
    },
    report,
  }),

  moveDivider: action({
    summary: 'Slides a divider sideways by some mm, keeping its angle.',
    returns: `{ pageId } ${PANELS}`,
    input: z.strictObject({ dividerId, dx: mm.default(0), dy: mm.default(0) }),
    label: 'Move divider',
    run: (ctx, { dividerId, dx, dy }) => {
      const pageId = pageOfDivider(ctx.project, dividerId);
      ctx.tx.run(moveDividerCommand, { pageId, edgeId: dividerId, dx, dy, keepAngle: true });
      return { pageId };
    },
    report,
  }),

  mergePanels: action({
    summary: 'Joins panels that touch by removing the dividers between them.',
    returns: `{ pageId, removedDividers } ${PANELS}`,
    input: z.strictObject({ panelIds: z.array(panelId).min(2) }),
    label: 'Merge panels',
    run: (ctx, { panelIds }) => {
      const pageId = samePage(ctx.project, panelIds, pageOfPanel);
      const { removed } = ctx.tx.run(mergeCommand, { pageId, panelIds });
      return { pageId, removedDividers: removed };
    },
    report,
  }),

  removeDividers: action({
    summary: 'Deletes dividers; the panels on both sides join.',
    returns: `{ pageId, removedDividers } ${PANELS}`,
    input: z.strictObject({ dividerIds: z.array(dividerId).min(1) }),
    label: 'Delete dividers',
    run: (ctx, { dividerIds }) => {
      const pageId = samePage(ctx.project, dividerIds, pageOfDivider);
      const { removed } = ctx.tx.run(removeDividersCommand, { pageId, edgeIds: dividerIds });
      return { pageId, removedDividers: removed };
    },
    report,
  }),

  setGutter: action({
    summary: 'Sets the space between a page’s panels, in mm.',
    returns: `{ pageId } ${PANELS}`,
    input: z.strictObject({
      pageId,
      gutter: z.number().min(0).max(100),
      rowRatio: z
        .number()
        .min(0)
        .max(10)
        .optional()
        .describe('Space between rows as a multiple of the space between columns.'),
    }),
    label: 'Change gutter',
    run: (ctx, input) => {
      requirePage(ctx.project, input.pageId);
      ctx.tx.run(setLayoutGutter, input);
      return { pageId: input.pageId };
    },
    report,
  }),

  updatePanels: action({
    summary:
      'Styles panels: border, corner radius, shadow, how far outer sides extend (live area, trim or bleed), and their notes.',
    returns: '{ pageId, panelIds }',
    input: z.strictObject({
      panelIds: z.array(panelId).min(1),
      notes: z.string().optional().describe('What happens in the panel.'),
      ...PanelPatchSchema.omit({ fill: true, notes: true }).shape,
    }),
    label: ({ panelIds }) => (panelIds.length > 1 ? 'Style panels' : 'Style panel'),
    run: (ctx, { panelIds, ...patch }) => {
      const pageId = samePage(ctx.project, panelIds, pageOfPanel);
      ctx.tx.run(updatePanelsCommand, { pageId, panelIds, patch });
      return { pageId, panelIds };
    },
  }),
};
