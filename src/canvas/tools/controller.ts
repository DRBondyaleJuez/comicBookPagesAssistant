import { HandTool } from './hand';
import { SelectTool } from './select';
import { SplitTool } from './split';
import { LineTool } from './line';
import { PointsTool } from './points';
import { ShapeTool } from './shape';
import { CropTool } from './crop';
import { TextTool } from './text';
import { BalloonTool } from './balloon';
import { SfxTool } from './sfxTool';
import type { Tool, ToolContext, ToolPointer } from './types';

export type CanvasToolId =
  'select' | 'hand' | 'split' | 'line' | 'shape' | 'points' | 'crop' | 'text' | 'balloon' | 'sfx';

/**
 * The shared pointer pipeline: a press picks the tool that owns the gesture
 * (the active tool, or the hand while panning with Space, the middle button or
 * touch) and later moves and the release go to that tool.
 */
export class ToolController {
  readonly tools: Record<CanvasToolId, Tool> = {
    select: new SelectTool(),
    hand: new HandTool(),
    split: new SplitTool(),
    line: new LineTool(),
    shape: new ShapeTool(),
    points: new PointsTool(),
    crop: new CropTool(),
    text: new TextTool(),
    balloon: new BalloonTool(),
    sfx: new SfxTool(),
  };
  private hovered: Tool | null = null;
  private owner: Tool | null = null;

  constructor(private readonly context: () => ToolContext) {}

  get busy() {
    return this.owner?.busy ?? false;
  }

  down(tool: CanvasToolId, p: ToolPointer) {
    // Multi-click tools (the line tool) stay busy between presses.
    if (this.owner?.busy && this.owner !== this.tools[tool]) return;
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

  /** Pointer movement without a gesture: hover feedback from the given tool. */
  hover(tool: CanvasToolId, p: ToolPointer): string | null {
    const next = this.tools[tool];
    if (this.hovered && this.hovered !== next) this.hovered.leave?.(this.context());
    this.hovered = next;
    return next.hover?.(this.context(), p) ?? null;
  }

  /** Passes a key to the busy tool, or else to `tool`. Returns true when handled. */
  key(tool: CanvasToolId, key: string): boolean {
    const target = this.owner?.busy ? this.owner : this.tools[tool];
    return target.key?.(this.context(), key) ?? false;
  }

  /** Clears hover feedback (pointer left, tool changed). */
  leave() {
    this.hovered?.leave?.(this.context());
    this.hovered = null;
  }

  /** Cancels the current gesture; true if there was one. */
  cancel(): boolean {
    const owner = this.owner;
    this.owner = null;
    return owner ? owner.cancel(this.context()) : false;
  }
}
