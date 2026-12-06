import { setShapeGeometry } from '@core/commands';
import { pageToShapeFrame, reframeShape, shapeNodes, shapePointToPage, type PathNode } from '@core/geometry';
import { findElement, type Point, type ShapeElement } from '@core/model';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px within which an anchor or handle can be grabbed. */
const GRAB_PX = 7;

type Part = 'p' | 'in' | 'out';
interface Grab {
  index: number;
  part: Part;
}

/** Nodes of a shape on the page (rotation applied), for drawing and hit testing. */
export function pageNodes(e: ShapeElement): PathNode[] {
  const toPage = (q: Point) => shapePointToPage(e, { x: (q.x - e.x) / e.width, y: (q.y - e.y) / e.height });
  return shapeNodes(e).map((n) => ({
    p: toPage(n.p),
    in: n.in ? toPage(n.in) : null,
    out: n.out ? toPage(n.out) : null,
  }));
}

/**
 * Point editing for polygons and paths (double-click one with the select
 * tool). Drag anchors to move them, drag handles to reshape curves (Alt
 * breaks the handle pair), Alt-click an anchor to delete it, and click away
 * or press Esc to stop.
 */
export class PointsTool implements Tool {
  readonly id = 'points';
  readonly cursor = 'default';
  private drag: { grab: Grab; original: ShapeElement; nodes: PathNode[]; gesture: number } | null = null;
  private gestures = 0;

  get busy() {
    return this.drag !== null;
  }

  private shape(ctx: ToolContext): ShapeElement | null {
    const id = ctx.editingShapeId;
    const page = ctx.pageId ? ctx.project.pages[ctx.pageId] : undefined;
    const found = id && page ? findElement(page.elements, id)?.element : undefined;
    return found?.type === 'shape' ? found : null;
  }

  private grabAt(ctx: ToolContext, e: ShapeElement, p: Point): Grab | null {
    const nodes = pageNodes(e);
    let best: (Grab & { d: number }) | null = null;
    nodes.forEach((n, index) => {
      for (const part of ['p', 'in', 'out'] as const) {
        const q = part === 'p' ? n.p : n[part];
        if (!q) continue;
        const d = Math.hypot(q.x - p.x, q.y - p.y) * ctx.zoom;
        // Anchors win ties, so a handle sitting on its anchor never hides it.
        if (d <= GRAB_PX && (!best || d < best.d - (part === 'p' ? 0.5 : 0))) best = { index, part, d };
      }
    });
    return best ? { index: (best as Grab).index, part: (best as Grab).part } : null;
  }

  hover(ctx: ToolContext, p: ToolPointer) {
    const e = this.shape(ctx);
    if (!e) return null;
    const grab = this.grabAt(ctx, e, p.world);
    return grab ? (p.alt && grab.part === 'p' ? 'not-allowed' : 'move') : null;
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0) return;
    const e = this.shape(ctx);
    const grab = e && this.grabAt(ctx, e, p.world);
    if (!e || !grab) {
      ctx.setEditingShape(null);
      return;
    }
    const nodes = shapeNodes(e);
    if (p.alt && grab.part === 'p') {
      const min = e.shape === 'polygon' || e.closed ? 3 : 2;
      if (nodes.length <= min) {
        ctx.setHint(`A ${e.shape === 'polygon' ? 'polygon' : 'path'} needs at least ${min} points`);
        return;
      }
      nodes.splice(grab.index, 1);
      this.commit(ctx, e, nodes);
      return;
    }
    this.drag = { grab, original: e, nodes, gesture: ++this.gestures };
  }

  move(ctx: ToolContext, p: ToolPointer) {
    const drag = this.drag;
    if (!drag) return;
    const { grab, original } = drag;
    const at = pageToShapeFrame(original, p.world);
    const nodes = shapeNodes(original).map((n) => ({ ...n }));
    const node = nodes[grab.index]!;
    if (grab.part === 'p') {
      const dx = at.x - node.p.x;
      const dy = at.y - node.p.y;
      const shift = (q: Point | null) => (q ? { x: q.x + dx, y: q.y + dy } : null);
      nodes[grab.index] = { p: at, in: shift(node.in), out: shift(node.out) };
    } else {
      const other: Part = grab.part === 'in' ? 'out' : 'in';
      node[grab.part] = at;
      // Smooth points keep their handles in line unless Alt breaks them.
      if (!p.alt && node[other]) {
        const len = Math.hypot(node[other]!.x - node.p.x, node[other]!.y - node.p.y);
        const dx = node.p.x - at.x;
        const dy = node.p.y - at.y;
        const d = Math.hypot(dx, dy) || 1;
        node[other] = { x: node.p.x + (dx / d) * len, y: node.p.y + (dy / d) * len };
      }
    }
    drag.nodes = nodes;
    this.commit(ctx, original, nodes, `${original.id}-${drag.gesture}`);
  }

  up() {
    this.drag = null;
  }

  cancel(ctx: ToolContext) {
    if (this.drag) {
      this.drag = null;
      return true;
    }
    if (ctx.editingShapeId) {
      ctx.setEditingShape(null);
      return true;
    }
    return false;
  }

  private commit(ctx: ToolContext, e: ShapeElement, nodes: PathNode[], merge?: string) {
    if (!ctx.pageId) return;
    const next = reframeShape(e, nodes);
    ctx.run(setShapeGeometry, {
      pageId: ctx.pageId,
      id: e.id,
      ...next,
      curves: e.shape === 'path' ? next.curves : [],
      merge,
    });
  }
}
