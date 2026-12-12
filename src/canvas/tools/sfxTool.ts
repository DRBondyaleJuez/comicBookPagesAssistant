import { newSfx, sfxFace, sfxGeometry } from '@core/sfx';
import { addElements } from '@core/commands';
import { findElement, type Point } from '@core/model';
import { sfxFontFor } from '../sfx';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px: a press that moves less than this is a click. */
const CLICK_PX = 3;

/**
 * SFX lettering (X). Click to drop a sound effect sized to its word, or drag
 * to draw its box. Clicking existing SFX selects it.
 */
export class SfxTool implements Tool {
  readonly id = 'sfx';
  readonly cursor = 'crosshair';
  private start: { world: Point; screen: Point } | null = null;

  get busy() {
    return this.start !== null;
  }

  hover() {
    return 'crosshair';
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0 || !ctx.pageId) return;
    const hit = ctx.renderer.hitTest(p.screen, ctx.container);
    const page = ctx.project.pages[ctx.pageId];
    if (hit?.kind === 'element' && !hit.locked && page) {
      const e = findElement(page.elements, hit.id)?.element;
      if (e?.type === 'sfx') {
        ctx.setSelection([e.id]);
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
    const sfx = newSfx(start.world);
    if (dragged) Object.assign(sfx, this.rect(start.world, p.world));
    else {
      // Give the box the word's real proportions when the font is known.
      const aspect = sfxGeometry(sfx, sfxFontFor(sfxFace(sfx))).aspect;
      if (Number.isFinite(aspect) && aspect > 0) {
        const width = sfx.height * aspect;
        sfx.x = start.world.x - width / 2;
        sfx.width = width;
      }
    }
    const result = ctx.run(addElements, { pageId: ctx.pageId, elements: [sfx] });
    if (result?.ids[0]) ctx.setSelection([result.ids[0]]);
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
