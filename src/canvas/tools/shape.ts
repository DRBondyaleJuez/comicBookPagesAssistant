import { addElements } from '@core/commands';
import { fitPath, type PathNode } from '@core/geometry';
import {
  createShapeElement,
  newId,
  type ElementId,
  type Point,
  type ShapeElement,
  type ShapeKind,
} from '@core/model';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Size (mm) of a shape placed with a click instead of a drag. */
export const DEFAULT_SHAPE_SIZE = 40;
/** Screen px: a press that moves less than this is a click. */
const CLICK_PX = 3;
/** Screen px within which a click on the first anchor closes the shape. */
const CLOSE_PX = 7;
/** Screen px: a second click this close to the last anchor finishes the shape. */
const FINISH_PX = 4;
const ANGLE_STEP = Math.PI / 4;

export const DEFAULT_BURST = { points: 12, innerRadius: 0.55, jitter: 0.3 };

type BoxGesture = {
  start: Point;
  current: Point;
  startScreen: Point;
  id: ElementId;
  alt: boolean;
  shift: boolean;
};

const isBoxKind = (kind: ShapeKind) => kind === 'rect' || kind === 'ellipse' || kind === 'star';

/**
 * Shapes (R rectangle, E ellipse, K burst, Y polygon, P pen). Rectangles,
 * ellipses and bursts are dragged out (Shift keeps them square, Alt draws
 * from the center) or placed with a click. Polygons are clicked corner by
 * corner; the pen does the same, and dragging while pressing pulls out
 * Bézier handles. Click the first point to close, press Enter to finish,
 * Backspace removes the last point and Esc cancels.
 */
export class ShapeTool implements Tool {
  readonly id = 'shape';
  readonly cursor = 'crosshair';
  private box: BoxGesture | null = null;
  private nodes: PathNode[] = [];
  /** The pen is pulling handles out of the last anchor. */
  private pulling: { screen: Point } | null = null;
  private pathId: ElementId = newId('element');

  get busy() {
    return this.box !== null || this.nodes.length > 0;
  }

  hover(ctx: ToolContext, p: ToolPointer) {
    if (this.nodes.length) this.previewPath(ctx, p);
    return 'crosshair';
  }

  leave(ctx: ToolContext) {
    if (!this.busy) ctx.renderer.setShapePreview(null);
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0 || !ctx.pageId) return;
    const kind = ctx.shapeKind;
    if (isBoxKind(kind)) {
      this.box = {
        start: p.world,
        current: p.world,
        startScreen: p.screen,
        id: newId('element'),
        alt: p.alt,
        shift: p.shift,
      };
      this.previewBox(ctx);
      return;
    }
    const first = this.nodes[0];
    const last = this.nodes.at(-1);
    const near = (q: Point, px: number) => Math.hypot(q.x - p.world.x, q.y - p.world.y) * ctx.zoom <= px;
    if (first && this.nodes.length >= (kind === 'polygon' ? 3 : 2) && near(first.p, CLOSE_PX)) {
      this.finish(ctx, true);
      return;
    }
    if (last && near(last.p, FINISH_PX)) {
      this.finish(ctx, kind === 'polygon');
      return;
    }
    if (!this.nodes.length) this.pathId = newId('element');
    this.nodes.push({ p: this.constrain(p), in: null, out: null });
    if (kind === 'path') this.pulling = { screen: p.screen };
    this.previewPath(ctx, p);
    ctx.setHint(
      kind === 'path'
        ? 'Click for corners, drag for curves · click the first point to close · Enter to finish'
        : 'Click to add corners · click the first point to close · Enter to finish',
    );
  }

  move(ctx: ToolContext, p: ToolPointer) {
    if (this.box) {
      this.box.current = p.world;
      this.box.alt = p.alt;
      this.box.shift = p.shift;
      this.previewBox(ctx);
      return;
    }
    const anchor = this.nodes.at(-1);
    if (this.pulling && anchor) {
      const far =
        Math.hypot(p.screen.x - this.pulling.screen.x, p.screen.y - this.pulling.screen.y) > CLICK_PX;
      anchor.out = far ? { ...p.world } : null;
      anchor.in = far ? { x: 2 * anchor.p.x - p.world.x, y: 2 * anchor.p.y - p.world.y } : null;
    }
    this.previewPath(ctx, p);
  }

  up(ctx: ToolContext, p: ToolPointer) {
    if (this.box) {
      const box = this.boxRect(ctx, p.screen);
      const id = this.box.id;
      this.box = null;
      ctx.renderer.setShapePreview(null);
      this.create(ctx, this.boxShape(ctx.shapeKind, box, id));
      return;
    }
    this.pulling = null;
  }

  key(ctx: ToolContext, key: string) {
    if (!this.nodes.length) return false;
    if (key === 'Enter') {
      this.finish(ctx, ctx.shapeKind === 'polygon');
      return true;
    }
    if (key === 'Backspace') {
      this.nodes.pop();
      if (!this.nodes.length) this.reset(ctx);
      else ctx.renderer.setShapePreview({ shape: this.pathShape(ctx.shapeKind, false), nodes: this.nodes });
      return true;
    }
    return false;
  }

  cancel(ctx: ToolContext) {
    const was = this.busy;
    this.box = null;
    this.reset(ctx);
    return was;
  }

  private reset(ctx: ToolContext) {
    this.nodes = [];
    this.pulling = null;
    ctx.renderer.setShapePreview(null);
    ctx.setHint(null);
  }

  /** Shift keeps a new segment at 45° steps. */
  private constrain(p: ToolPointer): Point {
    const last = this.nodes.at(-1);
    if (!last || !p.shift) return { ...p.world };
    const dx = p.world.x - last.p.x;
    const dy = p.world.y - last.p.y;
    const angle = Math.round(Math.atan2(dy, dx) / ANGLE_STEP) * ANGLE_STEP;
    const len = Math.hypot(dx, dy);
    return { x: last.p.x + Math.cos(angle) * len, y: last.p.y + Math.sin(angle) * len };
  }

  private boxRect(ctx: ToolContext, screen: Point) {
    const g = this.box!;
    const dragged = Math.hypot(screen.x - g.startScreen.x, screen.y - g.startScreen.y) > CLICK_PX;
    if (!dragged) {
      const s = DEFAULT_SHAPE_SIZE;
      return { x: g.start.x - s / 2, y: g.start.y - s / 2, width: s, height: s };
    }
    let dx = g.current.x - g.start.x;
    let dy = g.current.y - g.start.y;
    if (g.shift) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * side;
      dy = Math.sign(dy || 1) * side;
    }
    const min = 1 / ctx.zoom;
    if (g.alt) {
      const w = Math.max(min, Math.abs(dx) * 2);
      const h = Math.max(min, Math.abs(dy) * 2);
      return { x: g.start.x - w / 2, y: g.start.y - h / 2, width: w, height: h };
    }
    return {
      x: Math.min(g.start.x, g.start.x + dx),
      y: Math.min(g.start.y, g.start.y + dy),
      width: Math.max(min, Math.abs(dx)),
      height: Math.max(min, Math.abs(dy)),
    };
  }

  private boxShape(
    kind: ShapeKind,
    box: { x: number; y: number; width: number; height: number },
    id: ElementId,
  ) {
    return createShapeElement(box, kind, {
      id,
      ...(kind === 'star' && { burst: { ...DEFAULT_BURST } }),
    });
  }

  private previewBox(ctx: ToolContext) {
    const g = this.box!;
    const screen = {
      x: g.startScreen.x + (g.current.x - g.start.x) * ctx.zoom,
      y: g.startScreen.y + (g.current.y - g.start.y) * ctx.zoom,
    };
    ctx.renderer.setShapePreview({ shape: this.boxShape(ctx.shapeKind, this.boxRect(ctx, screen), g.id) });
  }

  private pathShape(kind: ShapeKind, closed: boolean, extra?: Point): ShapeElement | null {
    const nodes = extra ? [...this.nodes, { p: extra, in: null, out: null }] : this.nodes;
    if (nodes.length < 2) return null;
    const fitted = fitPath(nodes);
    return createShapeElement(fitted.box, kind, {
      id: this.pathId,
      points: fitted.points,
      curves: kind === 'path' ? fitted.curves : [],
      closed,
    });
  }

  private previewPath(ctx: ToolContext, p: ToolPointer) {
    const first = this.nodes[0];
    const closing =
      !!first &&
      this.nodes.length >= (ctx.shapeKind === 'polygon' ? 3 : 2) &&
      Math.hypot(first.p.x - p.world.x, first.p.y - p.world.y) * ctx.zoom <= CLOSE_PX;
    const cursor = this.pulling ? null : this.constrain(p);
    ctx.renderer.setShapePreview({
      shape: this.pathShape(ctx.shapeKind, closing, cursor && !closing ? cursor : undefined),
      nodes: this.nodes,
      cursor,
      closing,
    });
  }

  private finish(ctx: ToolContext, closed: boolean) {
    const kind = ctx.shapeKind;
    const enough = this.nodes.length >= (kind === 'polygon' ? 3 : 2);
    const shape = enough ? this.pathShape(kind, closed) : null;
    this.reset(ctx);
    if (!shape) {
      ctx.setHint(
        kind === 'polygon' ? 'A polygon needs at least 3 corners' : 'A path needs at least 2 points',
      );
      return;
    }
    this.create(ctx, closed ? shape : { ...shape, fill: { type: 'none' } });
  }

  private create(ctx: ToolContext, shape: ShapeElement) {
    if (!ctx.pageId) return;
    const result = ctx.run(addElements, { pageId: ctx.pageId, elements: [shape] });
    if (result) ctx.setSelection(result.ids);
  }
}
