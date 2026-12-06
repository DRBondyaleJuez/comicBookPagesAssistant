import { MIN_PANEL_SIZE, moveDivider, moveElements } from '@core/commands';
import { elementBounds, rectFromPoints, rectsIntersect, unionRects, type SnapGuide } from '@core/geometry';
import { dividerMoves, moveNodes, relayout, snapshotPanels, validateLayout } from '@core/layout';
import {
  findElement,
  flattenElements,
  type EdgeId,
  type Element,
  type ElementId,
  type LayoutGraph,
  type PanelId,
  type Point,
} from '@core/model';
import { dividerAt, dividerCursor, dividerSegment, panelAt } from '../layoutHit';
import { layoutGuide, layoutSnapValues, snapValue } from './layoutSnap';
import { snapMovingBox, snapTargets, type SnapContext } from './snapping';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px the pointer must travel before a press becomes a drag. */
export const DRAG_THRESHOLD = 3;
/** Screen px around a thin divider that still grabs it. */
const DIVIDER_GRAB_PX = 5;

type Gesture =
  | {
      kind: 'move';
      pointerId: number;
      start: Point;
      startScreen: Point;
      ids: ElementId[];
      /** Element clicked; a click without dragging on a multi-selection selects only it. */
      clicked: ElementId;
      shift: boolean;
      dragging: boolean;
      delta: Point;
    }
  | {
      kind: 'marquee';
      pointerId: number;
      start: Point;
      startScreen: Point;
      additive: boolean;
      base: ElementId[];
      /** Panel under the press; a click without dragging selects it. */
      panel: PanelId | null;
      dragging: boolean;
    }
  | {
      kind: 'divider';
      pointerId: number;
      start: Point;
      startScreen: Point;
      edgeId: EdgeId;
      dragging: boolean;
      /** Last accepted drag, or null while nothing valid has been previewed. */
      delta: Point | null;
      keepAngle: boolean;
    };

/**
 * Select (V): click to select, Shift-click to add or remove, drag to move with
 * snapping, drag on empty space for a box selection. Resizing and rotating are
 * done by the renderer's transform handles. Clicking a panel selects it, and
 * dragging a divider moves it with every panel that touches it.
 */
export class SelectTool implements Tool {
  readonly id = 'select';
  readonly cursor = 'default';
  private gesture: Gesture | null = null;

  get busy() {
    return this.gesture !== null;
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0 || !ctx.pageId) return;
    const hit = ctx.renderer.hitTest(p.screen, ctx.container);
    // Handles and guides are dragged by Konva itself.
    if (hit?.kind === 'transformer' || hit?.kind === 'guide') return;

    const page = ctx.project.pages[ctx.pageId];
    const layoutHits = !ctx.container && page && !(hit?.kind === 'element' && hit.layer === 'above');
    const edgeId =
      layoutHits && page ? dividerAt(page.layout, ctx.live, p.world, DIVIDER_GRAB_PX / ctx.zoom) : null;
    if (edgeId) {
      this.gesture = {
        kind: 'divider',
        pointerId: p.pointerId,
        start: p.world,
        startScreen: p.screen,
        edgeId,
        dragging: false,
        delta: null,
        keepAngle: false,
      };
      return;
    }

    if (hit?.kind === 'element' && !hit.locked) {
      const selected = ctx.selection.includes(hit.id);
      if (p.shift && selected) {
        ctx.setSelection(ctx.selection.filter((id) => id !== hit.id));
        return;
      }
      if (p.shift) ctx.setSelection([...ctx.selection, hit.id]);
      else if (!selected) ctx.setSelection([hit.id]);
      const unlocked = new Set(
        flattenElements(page?.elements ?? [])
          .filter((e) => !e.locked)
          .map((e) => e.id),
      );
      const ids = ctx.selection.filter((id) => unlocked.has(id));
      this.gesture = {
        kind: 'move',
        pointerId: p.pointerId,
        start: p.world,
        startScreen: p.screen,
        ids,
        clicked: hit.id,
        shift: p.shift,
        dragging: false,
        delta: { x: 0, y: 0 },
      };
      return;
    }

    const base = p.shift ? [...ctx.selection] : [];
    if (!p.shift && ctx.selection.length) ctx.setSelection([]);
    this.gesture = {
      kind: 'marquee',
      pointerId: p.pointerId,
      start: p.world,
      startScreen: p.screen,
      additive: p.shift,
      base,
      panel: layoutHits && page && !hit ? panelAt(page.layout, ctx.live, p.world) : null,
      dragging: false,
    };
  }

  hover(ctx: ToolContext, p: ToolPointer): string | null {
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    const hit = ctx.renderer.hitTest(p.screen, ctx.container);
    if (hit?.kind === 'element' && hit.layer === 'above') {
      ctx.setLayoutHover({ panel: null, edge: null });
      return hit.locked ? null : 'move';
    }
    if (page && !ctx.container && hit?.kind !== 'transformer' && hit?.kind !== 'guide') {
      const edge = dividerAt(page.layout, ctx.live, p.world, DIVIDER_GRAB_PX / ctx.zoom);
      if (edge) {
        ctx.setLayoutHover({ panel: null, edge });
        const seg = dividerSegment(page.layout, ctx.live, edge);
        return seg ? dividerCursor(seg[0], seg[1]) : 'move';
      }
      const panel = hit ? null : panelAt(page.layout, ctx.live, p.world);
      ctx.setLayoutHover({ panel, edge: null });
    } else {
      ctx.setLayoutHover({ panel: null, edge: null });
    }
    return hit?.kind === 'element' && !hit.locked ? 'move' : null;
  }

  leave(ctx: ToolContext) {
    ctx.setLayoutHover({ panel: null, edge: null });
  }

  move(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    if (!g || g.pointerId !== p.pointerId || !ctx.pageId) return;
    const travelled = Math.hypot(p.screen.x - g.startScreen.x, p.screen.y - g.startScreen.y);

    if (g.kind === 'divider') {
      if (!g.dragging && travelled < DRAG_THRESHOLD) return;
      g.dragging = true;
      this.dragDivider(ctx, g, p);
      return;
    }

    if (g.kind === 'marquee') {
      if (travelled < DRAG_THRESHOLD) return;
      if (!g.dragging) {
        g.dragging = true;
        ctx.setLayoutSelection({ panels: [], edges: [] });
      }
      const rect = rectFromPoints(g.start, p.world);
      ctx.renderer.setMarquee(rect);
      ctx.setSelection(mergeIds(g.base, this.inRect(ctx, rect)));
      return;
    }

    if (!g.dragging && travelled < DRAG_THRESHOLD) return;
    if (!g.ids.length) return;
    g.dragging = true;
    let dx = p.world.x - g.start.x;
    let dy = p.world.y - g.start.y;
    // Shift constrains the drag to the dominant axis.
    if (p.shift) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    const page = ctx.project.pages[ctx.pageId];
    const moving = flattenElements(page?.elements ?? []).filter((e) => g.ids.includes(e.id));
    const box = unionRects(moving.map(elementBounds));
    let guides: ReturnType<typeof snapMovingBox>['guides'] = [];
    if (page && box && !p.mod) {
      const snapCtx: SnapContext = {
        project: ctx.project,
        page,
        settings: ctx.snap,
        exclude: new Set(g.ids),
        gridSpacing: ctx.gridSpacing,
        guidesVisible: ctx.guidesVisible,
        candidates: snapCandidates(ctx, page.elements, g.ids),
      };
      const moved = { ...box, x: box.x + dx, y: box.y + dy };
      const snap = snapMovingBox(moved, snapTargets(snapCtx), snapCtx, ctx.zoom);
      if (!(p.shift && dx === 0)) dx += snap.dx;
      if (!(p.shift && dy === 0)) dy += snap.dy;
      guides = snap.guides.filter((s) => (s.axis === 'x' ? !(p.shift && dx === 0) : !(p.shift && dy === 0)));
    }
    g.delta = { x: dx, y: dy };
    ctx.renderer.previewMove(g.ids, dx, dy);
    ctx.renderer.setSmartGuides(guides);
  }

  up(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    if (!g || g.pointerId !== p.pointerId) return;
    this.gesture = null;
    if (g.kind === 'marquee') {
      ctx.renderer.setMarquee(null);
      if (!g.dragging) this.clickPanel(ctx, g.panel, p.shift);
      return;
    }
    ctx.renderer.setSmartGuides([]);
    if (g.kind === 'divider') {
      if (!g.dragging) {
        ctx.setSelection([]);
        ctx.setLayoutSelection({ panels: [], edges: [g.edgeId] });
      } else if (g.delta && ctx.pageId) {
        ctx.run(moveDivider, {
          pageId: ctx.pageId,
          edgeId: g.edgeId,
          dx: round(g.delta.x),
          dy: round(g.delta.y),
          keepAngle: g.keepAngle,
        });
      }
      ctx.renderer.previewLayout(null);
      return;
    }
    if (g.dragging) {
      const { x: dx, y: dy } = g.delta;
      if (ctx.pageId && (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6)) {
        ctx.run(moveElements, { pageId: ctx.pageId, ids: g.ids, dx: round(dx), dy: round(dy) });
      }
      ctx.renderer.endPreview();
    } else if (!g.shift && ctx.selection.length > 1) {
      ctx.setSelection([g.clicked]);
    }
  }

  cancel(ctx: ToolContext) {
    const g = this.gesture;
    if (!g) return false;
    this.gesture = null;
    ctx.renderer.setMarquee(null);
    ctx.renderer.setSmartGuides([]);
    if (g.kind === 'move') ctx.renderer.endPreview();
    else if (g.kind === 'divider') ctx.renderer.previewLayout(null);
    else ctx.setSelection(g.base);
    return true;
  }

  private clickPanel(ctx: ToolContext, panel: PanelId | null, shift: boolean) {
    const current = ctx.layoutSelection.panels;
    if (!panel) {
      if (!shift) ctx.setLayoutSelection({ panels: [], edges: [] });
      return;
    }
    ctx.setSelection([]);
    if (!shift) ctx.setLayoutSelection({ panels: [panel], edges: [] });
    else if (current.includes(panel))
      ctx.setLayoutSelection({ panels: current.filter((id) => id !== panel), edges: [] });
    else ctx.setLayoutSelection({ panels: [...current, panel], edges: [] });
  }

  /**
   * Previews a divider drag: the dragged divider snaps (by its middle) to
   * halves, thirds, guides and other nodes; Shift keeps its angle; layouts
   * that would break are not shown, so the last valid one stays.
   */
  private dragDivider(ctx: ToolContext, g: Extract<Gesture, { kind: 'divider' }>, p: ToolPointer) {
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    if (!page) return;
    const seg = dividerSegment(page.layout, ctx.live, g.edgeId);
    if (!seg) return;
    const edge = page.layout.edges.find((e) => e.id === g.edgeId)!;
    const delta = { x: p.world.x - g.start.x, y: p.world.y - g.start.y };
    const dir = { x: seg[1].x - seg[0].x, y: seg[1].y - seg[0].y };
    // Axis-aligned dividers move across themselves only.
    const axis = Math.abs(dir.x) < 1e-6 ? 'x' : Math.abs(dir.y) < 1e-6 ? 'y' : null;
    if (axis === 'x') delta.y = 0;
    if (axis === 'y') delta.x = 0;
    let guides: SnapGuide[] = [];
    if (axis && !p.mod) {
      const mid = (seg[0][axis] + seg[1][axis]) / 2 + delta[axis];
      const snapped = snapValue(
        mid,
        layoutSnapValues(ctx, page.layout, axis, undefined, [edge.a, edge.b]),
        ctx.zoom,
      );
      if (snapped !== null) {
        delta[axis] += snapped - mid;
        guides = [layoutGuide(ctx.live, axis, snapped)];
      }
    }
    ctx.renderer.setSmartGuides(guides);
    g.keepAngle = p.shift;
    const preview = previewDividerMove(page.layout, ctx.live, g.edgeId, delta, g.keepAngle);
    if (preview) {
      g.delta = delta;
      ctx.renderer.previewLayout(preview);
    }
  }

  /** Unlocked, visible top-level elements touching the rectangle. */
  private inRect(ctx: ToolContext, rect: ReturnType<typeof rectFromPoints>): ElementId[] {
    return containerOf(ctx)
      .filter((e) => e.visible && !e.locked && rectsIntersect(elementBounds(e), rect))
      .map((e) => e.id);
  }
}

/** The elements clicks can select: the open group's children or the page's top level. */
function containerOf(ctx: ToolContext): Element[] {
  const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
  if (!page) return [];
  const group = ctx.container ? findElement(page.elements, ctx.container)?.element : undefined;
  return group?.type === 'group' ? group.children : page.elements;
}

/** Other elements to snap to: top-level ones that don't hold the moving ones, plus siblings in the open group. */
function snapCandidates(ctx: ToolContext, top: readonly Element[], moving: readonly ElementId[]): Element[] {
  const set = new Set(moving);
  const holds = (e: Element): boolean =>
    e.type === 'group' && flattenElements(e.children).some((c) => set.has(c.id));
  const out = top.filter((e) => !holds(e));
  if (ctx.container) out.push(...containerOf(ctx).filter((e) => !set.has(e.id) && !holds(e)));
  return out;
}

function mergeIds(a: readonly ElementId[], b: readonly ElementId[]): ElementId[] {
  return [...new Set([...a, ...b])];
}

/** The layout after dragging a divider, or null if that would break it. */
export function previewDividerMove(
  layout: LayoutGraph,
  live: ToolContext['live'],
  edgeId: EdgeId,
  delta: Point,
  keepAngle: boolean,
): LayoutGraph | null {
  const copy = structuredClone(layout) as LayoutGraph;
  const before = snapshotPanels(copy, live);
  moveNodes(copy, live, dividerMoves(copy, live, edgeId, delta, keepAngle));
  relayout(copy, live, before);
  return validateLayout(copy, live, { minPanelSize: MIN_PANEL_SIZE }).length ? null : copy;
}

/** Keeps stored geometry tidy: 1/1000 mm. */
const round = (v: number) => Math.round(v * 1000) / 1000;
