import { newBalloon } from '@core/balloons';
import { addElements } from '@core/commands';
import { findElement, type BalloonElement, type Point } from '@core/model';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px: a press that moves less than this is a click. */
const CLICK_PX = 3;

/**
 * Balloons (B). Click to add a balloon of the chosen kind that sizes itself
 * around what you type, or drag to draw one at a fixed size. Clicking an
 * existing text or balloon edits it.
 */
export class BalloonTool implements Tool {
  readonly id = 'balloon';
  readonly cursor = 'crosshair';
  private start: { world: Point; screen: Point } | null = null;

  get busy() {
    return this.start !== null;
  }

  hover(ctx: ToolContext, p: ToolPointer) {
    const hit = ctx.renderer.hitTest(p.screen, ctx.container);
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    const e = hit?.kind === 'element' && page ? findElement(page.elements, hit.id)?.element : undefined;
    return e && hit?.kind === 'element' && !hit.locked && (e.type === 'text' || e.type === 'balloon')
      ? 'text'
      : 'crosshair';
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0 || !ctx.pageId) return;
    const hit = ctx.renderer.hitTest(p.screen, ctx.container);
    const page = ctx.project.pages[ctx.pageId];
    if (hit?.kind === 'element' && !hit.locked && page) {
      const e = findElement(page.elements, hit.id)?.element;
      if (e && (e.type === 'text' || e.type === 'balloon')) {
        ctx.setSelection([e.id]);
        ctx.editText(e, false);
        return;
      }
    }
    this.start = { world: p.world, screen: p.screen };
  }

  move(ctx: ToolContext, p: ToolPointer) {
    if (!this.start) return;
    ctx.renderer.setMarquee(this.rect(this.start.world, p.world));
  }

  up(ctx: ToolContext, p: ToolPointer) {
    const start = this.start;
    this.start = null;
    ctx.renderer.setMarquee(null);
    if (!start || !ctx.pageId) return;
    const dragged = Math.hypot(p.screen.x - start.screen.x, p.screen.y - start.screen.y) > CLICK_PX;
    const balloon = newBalloon(
      ctx.project,
      ctx.balloonKind,
      dragged ? this.rect(start.world, p.world) : start.world,
    );
    const result = ctx.run(addElements, { pageId: ctx.pageId, elements: [balloon] });
    const id = result?.ids[0];
    const page = ctx.project.pages[ctx.pageId];
    const added = id && page ? findElement(page.elements, id)?.element : undefined;
    if (added?.type !== 'balloon') return;
    ctx.setSelection([added.id]);
    ctx.editText(added as BalloonElement, false, { created: true });
  }

  cancel(ctx: ToolContext) {
    const was = this.busy;
    this.start = null;
    ctx.renderer.setMarquee(null);
    return was;
  }

  private rect(a: Point, b: Point) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.max(4, Math.abs(b.x - a.x)),
      height: Math.max(4, Math.abs(b.y - a.y)),
    };
  }
}
