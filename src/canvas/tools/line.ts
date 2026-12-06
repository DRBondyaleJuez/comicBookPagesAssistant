import { addDividerPath } from '@core/commands';
import { attachmentAt, type Attachment } from '@core/layout';
import type { Point } from '@core/model';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px within which a click attaches to a node, divider or the border. */
export const LINE_SNAP_PX = 7;
/** A second click this close to the last point (screen px) finishes the line. */
const FINISH_PX = 4;
const ANGLE_STEP = Math.PI / 4;

/**
 * Line (L): click to place the corners of a divider path. Clicks snap to
 * nodes, dividers (making T-junctions) and the live-area border. The path
 * finishes by itself when a later click lands on one of those, or with Enter
 * or a double-click; Backspace removes the last corner and Esc cancels.
 * Shift keeps segments at 45° steps.
 */
export class LineTool implements Tool {
  readonly id = 'line';
  readonly cursor = 'crosshair';
  private points: Point[] = [];

  get busy() {
    return this.points.length > 0;
  }

  hover(ctx: ToolContext, p: ToolPointer) {
    this.preview(ctx, p);
    return 'crosshair';
  }

  leave(ctx: ToolContext) {
    if (!this.busy) {
      ctx.renderer.setLinePreview(null);
      ctx.setHint(null);
    }
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0 || !ctx.pageId) return;
    const a = this.attach(ctx, p);
    if (!a) return;
    const last = this.points.at(-1);
    if (last && Math.hypot(a.point.x - last.x, a.point.y - last.y) * ctx.zoom <= FINISH_PX) {
      this.finish(ctx);
      return;
    }
    if (!last && a.kind === 'free') {
      ctx.setHint('Start a divider on the page border, another divider or a node');
      return;
    }
    this.points.push(a.point);
    if (this.points.length >= 2 && a.kind !== 'free') this.finish(ctx);
    else this.preview(ctx, p);
  }

  move(ctx: ToolContext, p: ToolPointer) {
    this.preview(ctx, p);
  }

  up() {}

  key(ctx: ToolContext, key: string) {
    if (key === 'Enter' && this.busy) {
      this.finish(ctx);
      return true;
    }
    if (key === 'Backspace' && this.busy) {
      this.points.pop();
      ctx.renderer.setLinePreview(this.busy ? { points: this.points, cursor: null, attach: null } : null);
      return true;
    }
    return false;
  }

  cancel(ctx: ToolContext) {
    const was = this.busy;
    this.points = [];
    ctx.renderer.setLinePreview(null);
    ctx.setHint(null);
    return was;
  }

  private finish(ctx: ToolContext) {
    const points = this.points;
    this.points = [];
    ctx.renderer.setLinePreview(null);
    ctx.setHint(null);
    if (points.length >= 2 && ctx.pageId) {
      ctx.run(addDividerPath, { pageId: ctx.pageId, points, snap: LINE_SNAP_PX / ctx.zoom });
    }
  }

  /** Where a click would go: Shift keeps 45° steps from the last point, then it snaps to the layout. */
  private attach(ctx: ToolContext, p: ToolPointer): Attachment | null {
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    if (!page) return null;
    let target = p.world;
    const last = this.points.at(-1);
    if (last && p.shift) {
      const dx = target.x - last.x;
      const dy = target.y - last.y;
      const angle = Math.round(Math.atan2(dy, dx) / ANGLE_STEP) * ANGLE_STEP;
      const len = Math.hypot(dx, dy);
      target = { x: last.x + Math.cos(angle) * len, y: last.y + Math.sin(angle) * len };
    }
    return attachmentAt(page.layout, ctx.live, target, LINE_SNAP_PX / ctx.zoom);
  }

  private preview(ctx: ToolContext, p: ToolPointer) {
    const a = this.attach(ctx, p);
    ctx.renderer.setLinePreview({
      points: this.points,
      cursor: a?.point ?? null,
      attach: a?.kind ?? null,
      invalid: !this.busy && a?.kind === 'free',
    });
    if (this.busy)
      ctx.setHint('Click to add corners · end on a border or divider · Enter to finish · Esc to cancel');
    else ctx.setHint(null);
  }
}
