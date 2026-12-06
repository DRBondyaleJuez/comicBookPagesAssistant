import { z } from 'zod';
import type { Draft } from 'immer';
import {
  dividerMoves,
  moveNodes,
  relayout,
  removeEdges,
  sharedEdges,
  snapshotPanels,
  splitFace,
  splitGrid,
  validateLayout,
  type OldPanel,
} from '../../layout';
import {
  EdgeIdSchema,
  FillSchema,
  NodeIdSchema,
  PageIdSchema,
  PanelIdSchema,
  PointSchema,
  StrokeSchema,
  liveArea,
  type EdgeId,
  type LayoutGraph,
  type PanelId,
  type Project,
  type Rect,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

/** Smallest panel (mm, rough width) a layout edit may leave behind. */
export const MIN_PANEL_SIZE = 2;

function layoutOf(draft: Draft<Project>, pageId: Parameters<typeof requirePage>[1]) {
  const page = requirePage(draft, pageId);
  return { layout: page.layout as LayoutGraph, live: liveArea(draft.settings) };
}

/** Rejects the command (so nothing changes) if the edited layout is broken. */
function ensureValid(layout: LayoutGraph, live: Rect) {
  const issues = validateLayout(layout, live, { minPanelSize: MIN_PANEL_SIZE });
  if (issues.length) {
    const first = issues[0]!;
    const hint =
      first.code === 'crossing'
        ? 'Dividers can only meet at nodes.'
        : first.code === 'small-panel'
          ? 'Leave more room between dividers.'
          : undefined;
    throw new CommandError('invalid-layout', first.message, hint);
  }
}

function edit<R>(layout: LayoutGraph, live: Rect, change: (before: OldPanel[]) => R): R {
  const before = snapshotPanels(layout, live);
  const result = change(before);
  relayout(layout, live, before);
  ensureValid(layout, live);
  return result;
}

const direction = PointSchema.refine((d) => Math.hypot(d.x, d.y) > 1e-9, 'Direction must not be zero');

export const splitPanel = defineCommand({
  type: 'layout.split',
  payload: z.object({
    pageId: PageIdSchema,
    /** A point inside the panel to cut; the cut runs through it. */
    through: PointSchema,
    /** Direction of the cut, e.g. {x:1,y:0} for a horizontal one. */
    direction,
  }),
  label: () => 'Split panel',
  apply: (draft, { pageId, through, direction }): { edgeId: EdgeId; created: PanelId[] } => {
    const { layout, live } = layoutOf(draft, pageId);
    const result = splitFace(layout, live, through, direction);
    if (!result) throw new CommandError('no-panel', 'There is no panel to split there');
    ensureValid(layout, live);
    return { edgeId: result.edgeId, created: result.match.created };
  },
});

export const splitPanelGrid = defineCommand({
  type: 'layout.splitGrid',
  payload: z.object({
    pageId: PageIdSchema,
    panelId: PanelIdSchema,
    axis: z.enum(['rows', 'columns']),
    /** Relative sizes, e.g. [1, 2, 1]. */
    ratios: z.array(z.number().positive().finite()).min(2).max(24),
  }),
  label: (p) => `Split into ${p.ratios.length} ${p.axis}`,
  apply: (draft, { pageId, panelId, axis, ratios }) => {
    const { layout, live } = layoutOf(draft, pageId);
    if (!layout.panels.some((p) => p.id === panelId)) {
      throw new CommandError('not-found', `Panel ${panelId} is not on page ${pageId}`);
    }
    splitGrid(layout, live, panelId, axis, ratios);
    ensureValid(layout, live);
  },
});

export const moveLayoutNodes = defineCommand({
  type: 'layout.moveNodes',
  payload: z.object({
    pageId: PageIdSchema,
    moves: z.array(z.object({ nodeId: NodeIdSchema, x: z.number().finite(), y: z.number().finite() })).min(1),
    merge: z.string().optional(),
  }),
  label: (p) => (p.moves.length > 1 ? 'Move divider' : 'Move node'),
  mergeKey: (p) => p.merge,
  apply: (draft, { pageId, moves }) => {
    const { layout, live } = layoutOf(draft, pageId);
    for (const m of moves) {
      if (!layout.nodes.some((n) => n.id === m.nodeId)) {
        throw new CommandError('not-found', `Node ${m.nodeId} is not on page ${pageId}`);
      }
    }
    edit(layout, live, () => moveNodes(layout, live, moves));
  },
});

export const moveDivider = defineCommand({
  type: 'layout.moveDivider',
  payload: z.object({
    pageId: PageIdSchema,
    edgeId: EdgeIdSchema,
    dx: z.number().finite(),
    dy: z.number().finite(),
    /** Slide parallel to itself instead of letting each end follow on its own. */
    keepAngle: z.boolean(),
  }),
  label: () => 'Move divider',
  apply: (draft, { pageId, edgeId, dx, dy, keepAngle }) => {
    const { layout, live } = layoutOf(draft, pageId);
    if (!layout.edges.some((e) => e.id === edgeId)) {
      throw new CommandError('not-found', `Divider ${edgeId} is not on page ${pageId}`);
    }
    edit(layout, live, () =>
      moveNodes(layout, live, dividerMoves(layout, live, edgeId, { x: dx, y: dy }, keepAngle)),
    );
  },
});

export const removeDividers = defineCommand({
  type: 'layout.removeEdges',
  payload: z.object({ pageId: PageIdSchema, edgeIds: z.array(EdgeIdSchema).min(1) }),
  label: (p) => (p.edgeIds.length > 1 ? 'Delete dividers' : 'Delete divider'),
  apply: (draft, { pageId, edgeIds }): { removed: EdgeId[] } => {
    const { layout, live } = layoutOf(draft, pageId);
    for (const id of edgeIds) {
      if (!layout.edges.some((e) => e.id === id)) {
        throw new CommandError('not-found', `Divider ${id} is not on page ${pageId}`);
      }
    }
    return edit(layout, live, () => ({ removed: removeEdges(layout, live, edgeIds) }));
  },
});

export const mergePanels = defineCommand({
  type: 'layout.mergePanels',
  payload: z.object({ pageId: PageIdSchema, panelIds: z.array(PanelIdSchema).min(2) }),
  label: () => 'Merge panels',
  apply: (draft, { pageId, panelIds }): { removed: EdgeId[] } => {
    const { layout, live } = layoutOf(draft, pageId);
    const shared = sharedEdges(layout, live, panelIds);
    if (!shared.length) {
      throw new CommandError(
        'not-adjacent',
        'These panels do not share a divider',
        'Select panels that touch.',
      );
    }
    return edit(layout, live, () => ({ removed: removeEdges(layout, live, shared) }));
  },
});

export const updatePanels = defineCommand({
  type: 'layout.updatePanels',
  payload: z.object({
    pageId: PageIdSchema,
    panelIds: z.array(PanelIdSchema).min(1),
    patch: z.object({
      border: StrokeSchema.partial().optional(),
      cornerRadius: z.number().finite().nonnegative().optional(),
      fill: FillSchema.optional(),
      notes: z.string().optional(),
    }),
    merge: z.string().optional(),
  }),
  label: (p) => (p.panelIds.length > 1 ? 'Style panels' : 'Style panel'),
  mergeKey: (p) => p.merge,
  apply: (draft, { pageId, panelIds, patch }) => {
    const page = requirePage(draft, pageId);
    for (const id of panelIds) {
      const panel = page.layout.panels.find((p) => p.id === id);
      if (!panel) throw new CommandError('not-found', `Panel ${id} is not on page ${pageId}`);
      if (patch.border) Object.assign(panel.border, patch.border);
      if (patch.cornerRadius !== undefined) panel.cornerRadius = patch.cornerRadius;
      if (patch.fill) panel.fill = patch.fill;
      if (patch.notes !== undefined) panel.notes = patch.notes;
    }
  },
});

export const setDividerGutter = defineCommand({
  type: 'layout.setEdgeGutter',
  payload: z.object({
    pageId: PageIdSchema,
    edgeIds: z.array(EdgeIdSchema).min(1),
    /** Gutter in mm, or null to use the page's gutter. */
    gutter: z.number().finite().nonnegative().max(100).nullable(),
    merge: z.string().optional(),
  }),
  label: () => 'Change divider gutter',
  mergeKey: (p) => p.merge,
  apply: (draft, { pageId, edgeIds, gutter }) => {
    const { layout, live } = layoutOf(draft, pageId);
    for (const id of edgeIds) {
      const edge = layout.edges.find((e) => e.id === id);
      if (!edge) throw new CommandError('not-found', `Divider ${id} is not on page ${pageId}`);
      if (gutter === null) delete edge.gutter;
      else edge.gutter = gutter;
    }
    ensureValid(layout, live);
  },
});

export const layoutCommands = [
  splitPanel,
  splitPanelGrid,
  moveLayoutNodes,
  moveDivider,
  removeDividers,
  mergePanels,
  updatePanels,
  setDividerGutter,
];
