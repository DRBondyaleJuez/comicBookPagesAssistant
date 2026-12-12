import {
  MIN_PANEL_SIZE,
  moveDivider,
  moveElements,
  moveLayoutNodes,
  containPlacement,
  panelUnder,
  setBalloonTails,
  setFill,
  updateFx,
  swapPanelImages,
} from '@core/commands';
import { isContainable } from '@core/balloons';
import { elementBounds, rectFromPoints, rectsIntersect, unionRects, type SnapGuide } from '@core/geometry';
import {
  computeLayout,
  computePanels,
  dividerMoves,
  moveNodes,
  relayout,
  snapshotPanels,
  validateLayout,
} from '@core/layout';
import {
  findElement,
  flattenElements,
  type EdgeId,
  type Element,
  type BalloonElement,
  type ElementId,
  type LayoutGraph,
  type NodeId,
  type PanelId,
  type Point,
} from '@core/model';
import { dividerAt, dividerCursor, dividerSegment, nodeAt, panelAt } from '../layoutHit';
import { layoutGuide, layoutSnapValues, snapValue } from './layoutSnap';
import { snapMovingBox, snapTargets, type SnapContext } from './snapping';
import { dragTail, selectedBalloon, tailGrabAt, type TailGrab } from './tails';
import { dragFocusCenter, focusGrabAt, selectedFocus, type FocusElement } from './fxCenter';
import { dragRadialHandle, radialGrabAt, type GradientGrab, type RadialHandle } from './gradientHandle';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px the pointer must travel before a press becomes a drag. */
export const DRAG_THRESHOLD = 3;
/** Screen px around a thin divider that still grabs it. */
const DIVIDER_GRAB_PX = 5;
/** Screen px around a node handle that grabs it. */
const NODE_GRAB_PX = 7;
const REFUSED = 'Dividers can only meet at nodes, and panels need some room';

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
      kind: 'node';
      pointerId: number;
      start: Point;
      startScreen: Point;
      nodeId: NodeId;
      origin: Point;
      dragging: boolean;
      /** Last accepted position, or null while nothing valid has been previewed. */
      target: Point | null;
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
    }
  | {
      /** Dragging the tip or bend handle of the selected balloon's tail. */
      kind: 'tail';
      pointerId: number;
      startScreen: Point;
      balloon: BalloonElement;
      grab: TailGrab;
      merge: string;
      dragging: boolean;
    }
  | {
      /** Dragging the center of the selected focus lines. */
      kind: 'focus';
      pointerId: number;
      startScreen: Point;
      fx: FocusElement;
      merge: string;
      dragging: boolean;
    }
  | {
      /** Dragging the center or radius of the radial gradient in the fill picker. */
      kind: 'gradient';
      pointerId: number;
      startScreen: Point;
      handle: RadialHandle;
      part: GradientGrab;
      merge: string;
      dragging: boolean;
    }
  | {
      /** Alt-drag from a panel with an image onto another panel swaps their images. */
      kind: 'swap';
      pointerId: number;
      startScreen: Point;
      from: PanelId;
      to: PanelId | null;
      dragging: boolean;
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
  /** Layout drags recompute at most once per animation frame. */
  private frame: number | null = null;
  private pending: (() => void) | null = null;
  private tailDrags = 0;

  private schedule(work: () => void) {
    this.pending = work;
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => this.flush());
  }

  private flush() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    const work = this.pending;
    this.pending = null;
    work?.();
  }

  get busy() {
    return this.gesture !== null;
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0 || !ctx.pageId) return;
    // Tail handles of the selected balloon sit on top of everything.
    const balloon = selectedBalloon(ctx);
    const grab = balloon && tailGrabAt(balloon, p.world, ctx.zoom);
    if (balloon && grab) {
      if (p.alt && grab.part === 'tip') {
        ctx.run(setBalloonTails, {
          pageId: ctx.pageId,
          id: balloon.id,
          tails: balloon.tails.filter((_, i) => i !== grab.index),
        });
        return;
      }
      this.gesture = {
        kind: 'tail',
        pointerId: p.pointerId,
        startScreen: p.screen,
        balloon,
        grab,
        merge: `drag:tail-${++this.tailDrags}`,
        dragging: false,
      };
      return;
    }
    const focus = selectedFocus(ctx);
    if (focus && focusGrabAt(focus, p.world, ctx.zoom)) {
      this.gesture = {
        kind: 'focus',
        pointerId: p.pointerId,
        startScreen: p.screen,
        fx: focus,
        merge: `drag:focus-${++this.tailDrags}`,
        dragging: false,
      };
      return;
    }
    const radial = ctx.gradientHandle;
    const part = radial && radialGrabAt(radial, p.world, ctx.zoom);
    if (radial && part) {
      this.gesture = {
        kind: 'gradient',
        pointerId: p.pointerId,
        startScreen: p.screen,
        handle: radial,
        part,
        merge: `drag:gradient-${++this.tailDrags}`,
        dragging: false,
      };
      return;
    }
    const hit = ctx.renderer.hitTest(p.screen, ctx.container);
    // Handles and guides are dragged by Konva itself.
    if (hit?.kind === 'transformer' || hit?.kind === 'guide') return;

    const page = ctx.project.pages[ctx.pageId];
    const layoutHits = !ctx.container && page && !(hit?.kind === 'element' && hit.layer === 'above');
    const nodeId =
      layoutHits && page
        ? nodeAt(page.layout, ctx.live, p.world, NODE_GRAB_PX / ctx.zoom, ctx.visibleNodes)
        : null;
    if (nodeId && page) {
      const origin = computeLayout(page.layout, ctx.live).positions.get(nodeId)!;
      this.gesture = {
        kind: 'node',
        pointerId: p.pointerId,
        start: p.world,
        startScreen: p.screen,
        nodeId,
        origin,
        dragging: false,
        target: null,
      };
      return;
    }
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

    if (p.alt && layoutHits && page && !hit) {
      const from = panelAt(page.layout, ctx.live, p.world);
      if (from && page.layout.panels.find((x) => x.id === from)?.fill.type === 'image') {
        this.gesture = {
          kind: 'swap',
          pointerId: p.pointerId,
          startScreen: p.screen,
          from,
          to: null,
          dragging: false,
        };
        return;
      }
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
    const balloon = selectedBalloon(ctx);
    const grab = balloon && tailGrabAt(balloon, p.world, ctx.zoom);
    if (grab) {
      ctx.setLayoutHover({ panel: null, edge: null, node: null });
      return p.alt && grab.part === 'tip' ? 'not-allowed' : grab.part === 'tip' ? 'crosshair' : 'pointer';
    }
    const focus = selectedFocus(ctx);
    if (focus && focusGrabAt(focus, p.world, ctx.zoom)) {
      ctx.setLayoutHover({ panel: null, edge: null, node: null });
      return 'crosshair';
    }
    const part = ctx.gradientHandle && radialGrabAt(ctx.gradientHandle, p.world, ctx.zoom);
    if (part) {
      ctx.setLayoutHover({ panel: null, edge: null, node: null });
      return part === 'center' ? 'crosshair' : 'ew-resize';
    }
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    const hit = ctx.renderer.hitTest(p.screen, ctx.container);
    if (hit?.kind === 'element' && hit.layer === 'above') {
      ctx.setLayoutHover({ panel: null, edge: null });
      return hit.locked ? null : 'move';
    }
    if (page && !ctx.container && hit?.kind !== 'transformer' && hit?.kind !== 'guide') {
      const node = nodeAt(page.layout, ctx.live, p.world, NODE_GRAB_PX / ctx.zoom, ctx.visibleNodes);
      ctx.setLayoutHover({ node });
      if (node) {
        ctx.setLayoutHover({ panel: null, edge: null });
        const locked = page.layout.nodes.find((n) => n.id === node)?.locked;
        return locked ? 'not-allowed' : 'move';
      }
      const edge = dividerAt(page.layout, ctx.live, p.world, DIVIDER_GRAB_PX / ctx.zoom);
      if (edge) {
        ctx.setLayoutHover({ panel: null, edge });
        const seg = dividerSegment(page.layout, ctx.live, edge);
        return seg ? dividerCursor(seg[0], seg[1]) : 'move';
      }
      const panel = hit ? null : panelAt(page.layout, ctx.live, p.world);
      ctx.setLayoutHover({ panel, edge: null });
    } else {
      ctx.setLayoutHover({ panel: null, edge: null, node: null });
    }
    return hit?.kind === 'element' && !hit.locked ? 'move' : null;
  }

  leave(ctx: ToolContext) {
    ctx.setLayoutHover({ panel: null, edge: null, node: null });
  }

  move(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    if (!g || g.pointerId !== p.pointerId || !ctx.pageId) return;
    const travelled = Math.hypot(p.screen.x - g.startScreen.x, p.screen.y - g.startScreen.y);

    if (g.kind === 'tail') {
      if (!g.dragging && travelled < DRAG_THRESHOLD) return;
      g.dragging = true;
      ctx.run(setBalloonTails, {
        pageId: ctx.pageId,
        id: g.balloon.id,
        tails: dragTail(g.balloon, g.grab, p.world),
        merge: g.merge,
      });
      return;
    }

    if (g.kind === 'focus') {
      if (!g.dragging && travelled < DRAG_THRESHOLD) return;
      g.dragging = true;
      ctx.run(updateFx, {
        pageId: ctx.pageId,
        ids: [g.fx.id],
        patch: { effect: { ...g.fx.effect, center: dragFocusCenter(g.fx, p.world) } },
        merge: g.merge,
      });
      return;
    }

    if (g.kind === 'gradient') {
      if (!g.dragging && travelled < DRAG_THRESHOLD) return;
      g.dragging = true;
      ctx.run(setFill, {
        pageId: g.handle.pageId,
        targets: [g.handle.target],
        fill: dragRadialHandle(g.handle, g.part, p.world),
        merge: g.merge,
      });
      return;
    }

    if (g.kind === 'divider' || g.kind === 'node') {
      if (!g.dragging && travelled < DRAG_THRESHOLD) return;
      g.dragging = true;
      const pointer = { ...p };
      this.schedule(() => {
        if (this.gesture !== g) return;
        if (g.kind === 'divider') this.dragDivider(ctx, g, pointer);
        else this.dragNode(ctx, g, pointer);
      });
      return;
    }

    if (g.kind === 'swap') {
      if (!g.dragging && travelled < DRAG_THRESHOLD) return;
      g.dragging = true;
      const page = ctx.project.pages[ctx.pageId];
      const over = page ? panelAt(page.layout, ctx.live, p.world) : null;
      g.to = over && over !== g.from ? over : null;
      ctx.renderer.setDropTarget(g.to ? { kind: 'panel', id: g.to } : null);
      ctx.setHint(g.to ? 'Release to swap the images' : 'Drag onto another panel to swap images');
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
    // A balloon kept inside panels stays inside the panel it is over.
    const only = moving.length === 1 ? moving[0]! : null;
    if (
      page &&
      only &&
      isContainable(only) &&
      only.containment === 'contain' &&
      page.elements.includes(only)
    ) {
      const panels = new Map(computePanels(page.layout, ctx.project.settings).map((s) => [s.id, s]));
      const over = panelUnder(panels, {
        x: only.x + only.width / 2 + dx,
        y: only.y + only.height / 2 + dy,
      });
      const fit = over ? containPlacement(only, panels.get(over)!, { x: dx, y: dy }) : null;
      if (fit && fit.scale === 1) {
        dx += fit.move.x;
        dy += fit.move.y;
      }
    }
    g.delta = { x: dx, y: dy };
    ctx.renderer.previewMove(g.ids, dx, dy);
    ctx.renderer.setSmartGuides(guides);
  }

  up(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    if (!g || g.pointerId !== p.pointerId) return;
    this.flush();
    this.gesture = null;
    if (g.kind === 'tail' || g.kind === 'focus' || g.kind === 'gradient') return;
    if (g.kind === 'node') {
      ctx.renderer.setSmartGuides([]);
      ctx.setInvalidNode(null);
      ctx.setHint(null);
      if (g.dragging && g.target && ctx.pageId) {
        ctx.run(moveLayoutNodes, {
          pageId: ctx.pageId,
          moves: [{ nodeId: g.nodeId, x: round(g.target.x), y: round(g.target.y) }],
        });
      }
      ctx.renderer.previewLayout(null);
      return;
    }
    if (g.kind === 'marquee') {
      ctx.renderer.setMarquee(null);
      if (!g.dragging) this.clickPanel(ctx, g.panel, p.shift);
      return;
    }
    if (g.kind === 'swap') {
      ctx.renderer.setDropTarget(null);
      ctx.setHint(null);
      if (!g.dragging) this.clickPanel(ctx, g.from, false);
      else if (g.to && ctx.pageId) {
        ctx.run(swapPanelImages, { pageId: ctx.pageId, a: g.from, b: g.to });
        ctx.setSelection([]);
        ctx.setLayoutSelection({ panels: [g.to], edges: [] });
      }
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
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.pending = null;
    ctx.renderer.setMarquee(null);
    ctx.renderer.setSmartGuides([]);
    ctx.setInvalidNode(null);
    ctx.setHint(null);
    if (g.kind === 'tail') {
      if (g.dragging && ctx.pageId) {
        ctx.run(setBalloonTails, {
          pageId: ctx.pageId,
          id: g.balloon.id,
          tails: g.balloon.tails,
          merge: g.merge,
        });
      }
    } else if (g.kind === 'focus') {
      if (g.dragging && ctx.pageId) {
        ctx.run(updateFx, {
          pageId: ctx.pageId,
          ids: [g.fx.id],
          patch: { effect: g.fx.effect },
          merge: g.merge,
        });
      }
    } else if (g.kind === 'gradient') {
      if (g.dragging) {
        ctx.run(setFill, {
          pageId: g.handle.pageId,
          targets: [g.handle.target],
          fill: g.handle.fill,
          merge: g.merge,
        });
      }
    } else if (g.kind === 'move') ctx.renderer.endPreview();
    else if (g.kind === 'divider' || g.kind === 'node') ctx.renderer.previewLayout(null);
    else if (g.kind === 'swap') ctx.renderer.setDropTarget(null);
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
    ctx.setHint(preview ? null : REFUSED);
  }

  /**
   * Previews a node drag. Free nodes snap their x and y to other nodes,
   * guides, halves and thirds; border nodes and T-junctions slide along their
   * host. A position the layout refuses marks the node red and keeps the last
   * valid layout on screen.
   */
  private dragNode(ctx: ToolContext, g: Extract<Gesture, { kind: 'node' }>, p: ToolPointer) {
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    const node = page?.layout.nodes.find((n) => n.id === g.nodeId);
    if (!page || !node) return;
    if (node.locked) {
      ctx.setHint('This node is locked');
      return;
    }
    const target = { x: g.origin.x + p.world.x - g.start.x, y: g.origin.y + p.world.y - g.start.y };
    const guides: SnapGuide[] = [];
    if (!p.mod) {
      for (const axis of ['x', 'y'] as const) {
        const snapped = snapValue(
          target[axis],
          layoutSnapValues(ctx, page.layout, axis, undefined, [g.nodeId]),
          ctx.zoom,
        );
        if (snapped !== null) {
          target[axis] = snapped;
          guides.push(layoutGuide(ctx.live, axis, snapped));
        }
      }
    }
    ctx.renderer.setSmartGuides(guides);
    const preview = previewNodeMove(page.layout, ctx.live, g.nodeId, target);
    if (preview) {
      g.target = target;
      ctx.renderer.previewLayout(preview);
    }
    ctx.setInvalidNode(preview ? null : g.nodeId);
    ctx.setHint(preview ? null : REFUSED);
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

/** The layout after moving one node, or null if that would break it. */
export function previewNodeMove(
  layout: LayoutGraph,
  live: ToolContext['live'],
  nodeId: NodeId,
  target: Point,
): LayoutGraph | null {
  const copy = structuredClone(layout) as LayoutGraph;
  const before = snapshotPanels(copy, live);
  moveNodes(copy, live, [{ nodeId, x: target.x, y: target.y }]);
  relayout(copy, live, before);
  return validateLayout(copy, live, { minPanelSize: MIN_PANEL_SIZE }).length ? null : copy;
}

/** Keeps stored geometry tidy: 1/1000 mm. */
const round = (v: number) => Math.round(v * 1000) / 1000;
