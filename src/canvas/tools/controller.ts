import { HandTool } from './hand';
import { SelectTool } from './select';
import type { Tool, ToolContext, ToolPointer } from './types';

export type CanvasToolId = 'select' | 'hand';

/**
 * The shared pointer pipeline: a press picks the tool that owns the gesture
 * (the active tool, or the hand while panning with Space, the middle button or
 * touch) and later moves and the release go to that tool.
 */
export class ToolController {
  readonly tools: Record<CanvasToolId, Tool> = { select: new SelectTool(), hand: new HandTool() };
  private owner: Tool | null = null;

  constructor(private readonly context: () => ToolContext) {}

  get busy() {
    return this.owner?.busy ?? false;
  }

  down(tool: CanvasToolId, p: ToolPointer) {
    if (this.owner?.busy) return;
    this.owner = this.tools[tool];
    this.owner.down(this.context(), p);
    if (!this.owner.busy) this.owner = null;
  }

  move(p: ToolPointer) {
    this.owner?.move(this.context(), p);
  }

  up(p: ToolPointer) {
    const owner = this.owner;
    if (!owner) return;
    owner.up(this.context(), p);
    if (!owner.busy) this.owner = null;
  }

  /** Cancels the current gesture; true if there was one. */
  cancel(): boolean {
    const owner = this.owner;
    this.owner = null;
    return owner ? owner.cancel(this.context()) : false;
  }
}
