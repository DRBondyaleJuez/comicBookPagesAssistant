import type { CanvasToolId, ToolController, ToolPointer } from '@canvas/tools';
import { worldToScreen } from '@canvas/viewport';
import type { Point, Rect } from '@core/model';
import type { EditorState } from '../stores/editor.svelte';

export interface KeyboardPointerOptions {
  editor: EditorState;
  tools: ToolController;
  /** The tool plain pointer input goes to. */
  tool: () => CanvasToolId;
  /** Where the pointer may go, in page mm. */
  bounds: () => Rect;
  /** Where it appears: the selected panel, the shape being edited or the page center. */
  start: () => Point;
  /** Points worth jumping to with Tab (nodes, anchors, handles), in page mm. */
  stops: () => readonly Point[];
}

const ID = -1;
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
export const arrowStep = (e: KeyboardEvent): Point | null => {
  const d = ARROWS[e.key];
  const step = e.shiftKey ? 10 : 1;
  return d ? { x: d.x * step, y: d.y * step } : null;
};

/**
 * A pointer moved with the keyboard, so every canvas tool works without a
 * mouse: arrows move it 1 mm (Shift: 10), Enter clicks, Space presses and
 * releases for drags, Tab jumps to the next node or handle. The tools get the
 * same events as from a real pointer.
 */
export class KeyboardPointer {
  /** Position in page mm, or null while hidden. */
  at = $state.raw<Point | null>(null);
  /** Space is holding the button down. */
  pressed = $state(false);

  constructor(private readonly o: KeyboardPointerOptions) {}

  get visible() {
    return this.at !== null;
  }

  show() {
    this.place(this.o.start());
  }

  hide() {
    if (!this.at) return;
    if (this.pressed) this.o.tools.cancel();
    this.pressed = false;
    this.at = null;
    this.o.tools.leave();
  }

  /** Moves by a step in mm, dragging if the button is held. */
  move(d: Point) {
    if (!this.at) return this.show();
    this.place({ x: this.at.x + d.x, y: this.at.y + d.y });
  }

  click() {
    if (!this.at) return;
    if (!this.pressed) this.o.tools.down(this.o.tool(), this.event());
    this.release();
  }

  /** Space: a press that stays down until the next one. Tools that take clicks one by one get a click. */
  toggle(multiClick: boolean) {
    if (!this.at) return;
    if (multiClick) return this.click();
    if (this.pressed) return this.release();
    this.o.tools.down(this.o.tool(), this.event());
    this.pressed = this.o.tools.busy;
  }

  /** Tab: to the next stop, in a stable order. Returns false when there are none. */
  jump(back: boolean): boolean {
    const stops = this.o.stops();
    if (!stops.length) return false;
    const at = this.at;
    const i = at ? stops.findIndex((s) => Math.hypot(s.x - at.x, s.y - at.y) < 0.01) : -1;
    const next = i < 0 ? (back ? stops.length - 1 : 0) : (i + (back ? -1 : 1) + stops.length) % stops.length;
    this.place(stops[next]!);
    return true;
  }

  private release() {
    this.o.tools.up(this.event());
    this.pressed = false;
    // The tool may have handed over (typing starts, the select tool is back).
    if (this.at && !this.o.tools.busy) this.o.tools.hover(this.o.tool(), this.event());
  }

  private place(p: Point) {
    const b = this.o.bounds();
    const clamp = (v: number, min: number, size: number) =>
      Math.round(Math.min(min + size, Math.max(min, v)) * 1000) / 1000;
    this.at = { x: clamp(p.x, b.x, b.width), y: clamp(p.y, b.y, b.height) };
    this.reveal();
    this.o.editor.cursor = this.at;
    if (this.o.tools.busy && this.pressed) this.o.tools.move(this.event());
    else this.o.tools.hover(this.o.tool(), this.event());
  }

  /** Pans so the pointer stays on screen. */
  private reveal() {
    const { editor } = this.o;
    const s = worldToScreen(editor.viewTransform, this.at!);
    const { width, height } = editor.viewportSize;
    const margin = 24;
    const over = (v: number, size: number) =>
      v < margin ? margin - v : v > size - margin ? size - margin - v : 0;
    const dx = over(s.x, width);
    const dy = over(s.y, height);
    if (dx || dy) editor.panBy(dx, dy);
  }

  private event(): ToolPointer {
    const world = this.at!;
    return {
      pointerId: ID,
      screen: worldToScreen(this.o.editor.viewTransform, world),
      world,
      button: 0,
      pointerType: 'keyboard',
      shift: false,
      alt: false,
      mod: false,
    };
  }
}
