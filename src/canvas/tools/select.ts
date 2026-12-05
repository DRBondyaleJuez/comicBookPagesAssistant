import { moveElements } from '@core/commands';
import { elementBounds, rectFromPoints, rectsIntersect, unionRects } from '@core/geometry';
import { findElement, flattenElements, type Element, type ElementId, type Point } from '@core/model';
import { snapMovingBox, snapTargets, type SnapContext } from './snapping';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px the pointer must travel before a press becomes a drag. */
export const DRAG_THRESHOLD = 3;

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
    };

/**
 * Select (V): click to select, Shift-click to add or remove, drag to move with
 * snapping, drag on empty space for a box selection. Resizing and rotating are
 * done by the renderer's transform handles.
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

    if (hit?.kind === 'element' && !hit.locked) {
      const selected = ctx.selection.includes(hit.id);
      if (p.shift && selected) {
        ctx.setSelection(ctx.selection.filter((id) => id !== hit.id));
        return;
      }
      if (p.shift) ctx.setSelection([...ctx.selection, hit.id]);
      else if (!selected) ctx.setSelection([hit.id]);
      const page = ctx.project.pages[ctx.pageId];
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
    };
  }

  move(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    if (!g || g.pointerId !== p.pointerId || !ctx.pageId) return;
    const travelled = Math.hypot(p.screen.x - g.startScreen.x, p.screen.y - g.startScreen.y);

    if (g.kind === 'marquee') {
      if (travelled < DRAG_THRESHOLD) return;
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
      return;
    }
    ctx.renderer.setSmartGuides([]);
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
    else ctx.setSelection(g.base);
    return true;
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

/** Keeps stored geometry tidy: 1/1000 mm. */
const round = (v: number) => Math.round(v * 1000) / 1000;
