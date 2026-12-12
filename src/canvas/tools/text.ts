import { fitText } from '@core/text';
import {
  cloneTextStyle,
  createTextElement,
  findElement,
  type Point,
  type Project,
  type TextElement,
  type TextStyle,
  type TextStyleId,
} from '@core/model';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px: a press that moves less than this is a click. */
const CLICK_PX = 3;

/** The style new text starts with: the project's "Dialogue" style (or its first), linked. */
export function newTextStyle(project: Project): { style: TextStyle; styleId?: TextStyleId } {
  const def = project.textStyles.find((s) => s.name.toLowerCase() === 'dialogue') ?? project.textStyles[0];
  return def
    ? { style: cloneTextStyle(def.style), styleId: def.id }
    : { style: createTextElement({ x: 0, y: 0, width: 1, height: 1 }, '').style };
}

/**
 * Text (T). Click to start an auto-width text at the pointer, drag to draw a
 * fixed text box, or click an existing text or balloon to edit it. Typing
 * happens in the in-place editor; the text is added when typing ends.
 */
export class TextTool implements Tool {
  readonly id = 'text';
  readonly cursor = 'text';
  private start: { world: Point; screen: Point } | null = null;

  get busy() {
    return this.start !== null;
  }

  hover() {
    return 'text';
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
    const { style, styleId } = newTextStyle(ctx.project);
    const containment = ctx.project.containmentDefaults.text ?? 'float';
    let element: TextElement;
    if (dragged) {
      element = createTextElement(this.rect(start.world, p.world), '', {
        style,
        styleId,
        autoFit: 'none',
        containment,
      });
    } else {
      // The click marks where the line is anchored: its start, middle or end, per the alignment.
      const size = fitText('', style, { width: 1, height: 1 }, 'autoWidth');
      const anchor = style.align === 'center' ? 0.5 : style.align === 'right' ? 1 : 0;
      element = createTextElement(
        {
          x: start.world.x - size.width * anchor,
          y: start.world.y - size.height / 2,
          width: size.width,
          height: size.height,
        },
        '',
        { style, styleId, autoFit: 'autoWidth', containment },
      );
    }
    ctx.editText(element, true);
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
      width: Math.max(1, Math.abs(b.x - a.x)),
      height: Math.max(1, Math.abs(b.y - a.y)),
    };
  }
}
