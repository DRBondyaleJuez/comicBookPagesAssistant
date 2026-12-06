import { MIN_PANEL_SIZE, splitPanel } from '@core/commands';
import { boundingBox, distance, polygonContains } from '@core/geometry';
import { chordThrough, computeLayout, splitFace, validateLayout } from '@core/layout';
import type { LayoutGraph, Point } from '@core/model';
import { layoutGuide, layoutSnapValues, snapValue, type Axis } from './layoutSnap';
import { DRAG_THRESHOLD } from './select';
import type { Tool, ToolContext, ToolPointer } from './types';

interface Cut {
  through: Point;
  direction: Point;
  a: Point;
  b: Point;
  invalid: boolean;
}

const ANGLE_STEP = (15 * Math.PI) / 180;

/**
 * Split (S): hover a panel to preview a cut through the pointer, horizontal by
 * default (Tab switches to vertical); click to cut. Drag to draw an angled cut
 * (Shift snaps the angle to 15° steps). Ctrl turns snapping off.
 */
export class SplitTool implements Tool {
  readonly id = 'split';
  readonly cursor = 'crosshair';
  private gesture: {
    pointerId: number;
    start: Point;
    startScreen: Point;
    cut: Cut | null;
    dragging: boolean;
  } | null = null;

  get busy() {
    return this.gesture !== null;
  }

  hover(ctx: ToolContext, p: ToolPointer) {
    const cut = this.straightCut(ctx, p);
    ctx.renderer.setSplitPreview(cut);
    return 'crosshair';
  }

  leave(ctx: ToolContext) {
    ctx.renderer.setSplitPreview(null);
    ctx.renderer.setSmartGuides([]);
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0 || !ctx.pageId) return;
    this.gesture = {
      pointerId: p.pointerId,
      start: p.world,
      startScreen: p.screen,
      cut: this.straightCut(ctx, p),
      dragging: false,
    };
  }

  move(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    if (!g || g.pointerId !== p.pointerId) return;
    if (
      !g.dragging &&
      Math.hypot(p.screen.x - g.startScreen.x, p.screen.y - g.startScreen.y) < DRAG_THRESHOLD * 2
    )
      return;
    g.dragging = true;
    let dir = { x: p.world.x - g.start.x, y: p.world.y - g.start.y };
    if (p.shift) {
      const angle = Math.round(Math.atan2(dir.y, dir.x) / ANGLE_STEP) * ANGLE_STEP;
      const len = Math.hypot(dir.x, dir.y);
      dir = { x: Math.cos(angle) * len, y: Math.sin(angle) * len };
    }
    ctx.renderer.setSmartGuides([]);
    g.cut = this.cutThrough(ctx, g.start, dir);
    ctx.renderer.setSplitPreview(g.cut);
  }

  up(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    if (!g || g.pointerId !== p.pointerId) return;
    this.gesture = null;
    const cut = g.cut;
    ctx.renderer.setSmartGuides([]);
    ctx.renderer.setSplitPreview(null);
    if (cut && !cut.invalid && ctx.pageId) {
      ctx.run(splitPanel, { pageId: ctx.pageId, through: cut.through, direction: cut.direction });
    }
    this.hover(ctx, p);
  }

  cancel(ctx: ToolContext) {
    const was = this.busy;
    this.gesture = null;
    this.leave(ctx);
    return was;
  }

  private layout(ctx: ToolContext): LayoutGraph | null {
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    return page?.layout ?? null;
  }

  /** A horizontal or vertical cut through the pointer, snapped to thirds, halves and guides. */
  private straightCut(ctx: ToolContext, p: ToolPointer): Cut | null {
    const layout = this.layout(ctx);
    if (!layout) return null;
    const vertical = ctx.splitVertical;
    const direction = vertical ? { x: 0, y: 1 } : { x: 1, y: 0 };
    const axis: Axis = vertical ? 'x' : 'y';
    const face = computeLayout(layout, ctx.live).faces.find((f) => polygonContains(f.polygon, p.world));
    const through = { ...p.world };
    let guides: ReturnType<typeof layoutGuide>[] = [];
    if (face && !p.mod) {
      const snapped = snapValue(
        through[axis],
        layoutSnapValues(ctx, layout, axis, boundingBox(face.polygon)),
        ctx.zoom,
      );
      if (snapped !== null) {
        through[axis] = snapped;
        guides = [layoutGuide(ctx.live, axis, snapped)];
      }
    }
    ctx.renderer.setSmartGuides(guides);
    return this.cutThrough(ctx, through, direction);
  }

  private cutThrough(ctx: ToolContext, through: Point, direction: Point): Cut | null {
    const layout = this.layout(ctx);
    if (!layout || Math.hypot(direction.x, direction.y) < 1e-9) return null;
    const face = computeLayout(layout, ctx.live).faces.find((f) => polygonContains(f.polygon, through));
    const chord = face && chordThrough(face, through, direction);
    if (!chord) return null;
    // Try the cut on a copy to tell the user up front whether it would be accepted.
    const copy = structuredClone(layout) as LayoutGraph;
    const ok = splitFace(copy, ctx.live, through, direction);
    const invalid = !ok || validateLayout(copy, ctx.live, { minPanelSize: MIN_PANEL_SIZE }).length > 0;
    return {
      through,
      direction,
      a: chord[0],
      b: chord[1],
      invalid: invalid || distance(chord[0], chord[1]) < 1,
    };
  }
}
