import type { Tool, ToolContext, ToolPointer } from './types';

/** Drags the view. Also used temporarily for Space, middle-button and touch panning. */
export class HandTool implements Tool {
  readonly id = 'hand';
  readonly cursor = 'grab';
  private last: { id: number; x: number; y: number } | null = null;

  get busy() {
    return this.last !== null;
  }

  down(_ctx: ToolContext, p: ToolPointer) {
    this.last = { id: p.pointerId, x: p.screen.x, y: p.screen.y };
  }

  move(ctx: ToolContext, p: ToolPointer) {
    if (this.last?.id !== p.pointerId) return;
    ctx.panBy(p.screen.x - this.last.x, p.screen.y - this.last.y);
    this.last = { id: p.pointerId, x: p.screen.x, y: p.screen.y };
  }

  up(_ctx: ToolContext, p: ToolPointer) {
    if (this.last?.id === p.pointerId) this.last = null;
  }

  cancel() {
    const was = this.busy;
    this.last = null;
    return was;
  }
}
