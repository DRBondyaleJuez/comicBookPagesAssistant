import { z } from 'zod';
import type { Draft } from 'immer';
import {
  LayoutError,
  addPath,
  horizontalEdges,
  deleteNode,
  detachNode,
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
  BorderEffectSchema,
  EdgeIdSchema,
  ElementSchema,
  FillSchema,
  ShadowSchema,
  LayoutGraphSchema,
  NodeIdSchema,
  PageIdSchema,
  PanelIdSchema,
  PanelSideExtentSchema,
  PointSchema,
  StrokeSchema,
  allElementIds,
  liveArea,
  type EdgeId,
  type Element,
  type LayoutGraph,
  type NodeId,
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
  try {
    const result = change(before);
    relayout(layout, live, before);
    ensureValid(layout, live);
    return result;
  } catch (err) {
    if (!(err instanceof LayoutError)) throw err;
    throw new CommandError(
      'invalid-layout',
      'That would leave dividers that rest on each other in a loop',
      'Move one of their ends to another divider first.',
    );
  }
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
    /** Moves with the same merge key in quick succession become one undo step (arrow keys). */
    merge: z.string().optional(),
  }),
  label: () => 'Move divider',
  mergeKey: (p) => (p.merge ? `layout.moveDivider:${p.merge}` : undefined),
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

/** What can be restyled on a panel. Fields left out keep their value. */
export const PanelPatchSchema = z.object({
  border: StrokeSchema.partial().optional(),
  borderEffect: BorderEffectSchema.partial().optional(),
  /** Outer sides that reach past the live area, to the trim or the bleed. */
  extent: z
    .object({
      top: PanelSideExtentSchema,
      right: PanelSideExtentSchema,
      bottom: PanelSideExtentSchema,
      left: PanelSideExtentSchema,
    })
    .partial()
    .optional(),
  cornerRadius: z.number().finite().nonnegative().optional(),
  fill: FillSchema.optional(),
  shadow: ShadowSchema.nullable().optional(),
  notes: z.string().optional(),
});

export const updatePanels = defineCommand({
  type: 'layout.updatePanels',
  payload: z.object({
    pageId: PageIdSchema,
    panelIds: z.array(PanelIdSchema).min(1),
    patch: PanelPatchSchema,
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
      if (patch.borderEffect) Object.assign(panel.borderEffect, patch.borderEffect);
      if (patch.extent) Object.assign(panel.extent, patch.extent);
      if (patch.cornerRadius !== undefined) panel.cornerRadius = patch.cornerRadius;
      if (patch.fill) panel.fill = patch.fill;
      if (patch.shadow !== undefined) panel.shadow = patch.shadow;
      if (patch.notes !== undefined) panel.notes = patch.notes;
    }
  },
});

export const replacePageContent = defineCommand({
  type: 'page.applySpec',
  payload: z.object({
    pageId: PageIdSchema,
    /** The whole new layout, in page mm. */
    layout: LayoutGraphSchema,
    /** Every element the page keeps or gets, bottom to top. */
    elements: z.array(ElementSchema),
  }),
  label: () => 'Apply page spec',
  apply: (draft, { pageId, layout, elements }) => {
    const page = requirePage(draft, pageId);
    const ids = allElementIds(elements);
    if (new Set(ids).size < ids.length) {
      throw new CommandError('duplicate-id', 'Two elements have the same id');
    }
    ensureValid(layout, liveArea(draft.settings));
    page.layout = layout;
    page.elements = elements as Draft<Element>[];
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

export const setLayoutGutter = defineCommand({
  type: 'layout.setGutter',
  payload: z.object({
    pageId: PageIdSchema,
    /** The page's gutter in mm. */
    gutter: z.number().finite().nonnegative().max(100),
    /**
     * Gutters between rows as a multiple of the gutter between columns. When
     * given, every divider's own override is replaced by it (1 clears them).
     */
    rowRatio: z.number().finite().min(0).max(10).optional(),
    merge: z.string().optional(),
  }),
  label: (p) => (p.rowRatio !== undefined ? 'Change gutter ratio' : 'Change gutter'),
  mergeKey: (p) => p.merge,
  apply: (draft, { pageId, gutter, rowRatio }) => {
    const { layout, live } = layoutOf(draft, pageId);
    layout.gutter = gutter;
    if (rowRatio !== undefined) {
      const rows = new Set(horizontalEdges(layout, live));
      for (const edge of layout.edges) {
        if (rows.has(edge.id) && Math.abs(rowRatio - 1) > 1e-9) edge.gutter = gutter * rowRatio;
        else delete edge.gutter;
      }
    }
    ensureValid(layout, live);
  },
});

export const addDividerPath = defineCommand({
  type: 'layout.addPath',
  payload: z.object({
    pageId: PageIdSchema,
    /** Polyline corners in page mm; ends should sit on the border, a divider or a node. */
    points: z.array(PointSchema).min(2).max(200),
    /** How close (mm) a point must be to a node, divider or the border to attach to it. */
    snap: z.number().finite().nonnegative().max(50),
  }),
  label: (p) => (p.points.length > 2 ? 'Draw dividers' : 'Draw divider'),
  apply: (draft, { pageId, points, snap }): { nodeIds: NodeId[]; edgeIds: EdgeId[] } => {
    const { layout, live } = layoutOf(draft, pageId);
    const result = edit(layout, live, () => addPath(layout, live, points, snap));
    if (!result.edgeIds.length) throw new CommandError('empty-path', 'The line has no length');
    return result;
  },
});

function requireNode(layout: LayoutGraph, id: NodeId, pageId: string) {
  const node = layout.nodes.find((n) => n.id === id);
  if (!node) throw new CommandError('not-found', `Node ${id} is not on page ${pageId}`);
  return node;
}

export const setNodeLock = defineCommand({
  type: 'layout.setNodeLock',
  payload: z.object({ pageId: PageIdSchema, nodeIds: z.array(NodeIdSchema).min(1), locked: z.boolean() }),
  label: (p) => (p.locked ? 'Lock node' : 'Unlock node'),
  apply: (draft, { pageId, nodeIds, locked }) => {
    const { layout } = layoutOf(draft, pageId);
    for (const id of nodeIds) requireNode(layout, id, pageId).locked = locked;
  },
});

export const detachLayoutNode = defineCommand({
  type: 'layout.detachNode',
  payload: z.object({ pageId: PageIdSchema, nodeId: NodeIdSchema }),
  label: () => 'Detach node',
  apply: (draft, { pageId, nodeId }) => {
    const { layout, live } = layoutOf(draft, pageId);
    requireNode(layout, nodeId, pageId);
    const ok = edit(layout, live, () => detachNode(layout, live, nodeId));
    if (!ok) throw new CommandError('not-attached', 'Only nodes sitting on a divider can be detached');
  },
});

export const deleteLayoutNode = defineCommand({
  type: 'layout.deleteNode',
  payload: z.object({ pageId: PageIdSchema, nodeId: NodeIdSchema }),
  label: () => 'Delete node',
  apply: (draft, { pageId, nodeId }): { removed: EdgeId[] } => {
    const { layout, live } = layoutOf(draft, pageId);
    requireNode(layout, nodeId, pageId);
    return edit(layout, live, () => ({ removed: deleteNode(layout, live, nodeId) }));
  },
});

export const layoutCommands = [
  replacePageContent,
  addDividerPath,
  setNodeLock,
  detachLayoutNode,
  deleteLayoutNode,
  splitPanel,
  splitPanelGrid,
  moveLayoutNodes,
  moveDivider,
  removeDividers,
  mergePanels,
  updatePanels,
  setDividerGutter,
  setLayoutGutter,
];
