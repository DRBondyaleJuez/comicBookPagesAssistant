import { panImage, polygonContains, rectPolygon, scaleImageAround } from '@core/geometry';
import type { ImageFill, Point } from '@core/model';
import { cropHandles, toFrameSpace } from '../cropHandles';
import type { Tool, ToolContext, ToolPointer } from './types';

/** Screen px within which a crop handle can be grabbed. */
const GRAB_PX = 8;
const ROTATE_STEP = 15;

type Gesture =
  | { kind: 'pan'; start: Point; fill: ImageFill }
  | { kind: 'scale'; pivot: Point; startDist: number; fill: ImageFill }
  | { kind: 'rotate'; center: Point; startAngle: number; fill: ImageFill };

const degrees = (r: number) => (r * 180) / Math.PI;

function normalize(deg: number) {
  const d = ((deg % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}

/**
 * Crop mode for an image fill: drag inside to move the image, drag a corner
 * to scale it, drag the round handle to rotate it (Shift snaps to 15°).
 * Clicking outside the image and its frame finishes.
 */
export class CropTool implements Tool {
  readonly id = 'crop';
  readonly cursor = 'move';
  private gesture: Gesture | null = null;

  get busy() {
    return this.gesture !== null;
  }

  private handles(ctx: ToolContext) {
    const crop = ctx.crop;
    const asset = crop ? ctx.project.assets[crop.fill.assetId] : undefined;
    return crop && asset ? { crop, asset, h: cropHandles(crop, asset, ctx.zoom) } : null;
  }

  private grab(ctx: ToolContext, world: Point) {
    const found = this.handles(ctx);
    if (!found) return null;
    const near = (q: Point) => Math.hypot(q.x - world.x, q.y - world.y) * ctx.zoom <= GRAB_PX;
    if (near(found.h.rotate)) return { ...found, part: 'rotate' as const, corner: -1 };
    const corner = found.h.corners.findIndex(near);
    if (corner >= 0) return { ...found, part: 'corner' as const, corner };
    const inFrame = polygonContains(rectPolygon(found.crop.frame), toFrameSpace(found.crop, world));
    if (inFrame || polygonContains(found.h.corners, world))
      return { ...found, part: 'image' as const, corner: -1 };
    return { ...found, part: null, corner: -1 };
  }

  hover(ctx: ToolContext, p: ToolPointer) {
    const g = this.grab(ctx, p.world);
    if (!g?.part) return 'default';
    if (g.part === 'rotate') return 'grab';
    if (g.part === 'corner') return g.corner % 2 === 0 ? 'nwse-resize' : 'nesw-resize';
    return 'move';
  }

  down(ctx: ToolContext, p: ToolPointer) {
    if (p.button !== 0) return;
    const g = this.grab(ctx, p.world);
    if (!g) return;
    const { crop, h } = g;
    const fill = crop.fill;
    if (g.part === 'rotate') {
      this.gesture = {
        kind: 'rotate',
        center: h.center,
        startAngle: Math.atan2(p.world.y - h.center.y, p.world.x - h.center.x),
        fill,
      };
    } else if (g.part === 'corner') {
      const pivot = toFrameSpace(crop, h.center);
      const at = toFrameSpace(crop, p.world);
      this.gesture = {
        kind: 'scale',
        pivot,
        startDist: Math.max(1e-6, Math.hypot(at.x - pivot.x, at.y - pivot.y)),
        fill,
      };
    } else if (g.part === 'image') {
      this.gesture = { kind: 'pan', start: toFrameSpace(crop, p.world), fill };
    } else {
      ctx.finishCrop();
    }
  }

  move(ctx: ToolContext, p: ToolPointer) {
    const g = this.gesture;
    const crop = ctx.crop;
    const asset = crop ? ctx.project.assets[crop.fill.assetId] : undefined;
    if (!g || !crop || !asset) return;
    if (g.kind === 'pan') {
      const at = toFrameSpace(crop, p.world);
      ctx.setCropFill(panImage(g.fill, crop.frame, { x: at.x - g.start.x, y: at.y - g.start.y }));
    } else if (g.kind === 'scale') {
      const at = toFrameSpace(crop, p.world);
      const factor = Math.hypot(at.x - g.pivot.x, at.y - g.pivot.y) / g.startDist;
      ctx.setCropFill(scaleImageAround(g.fill, asset, crop.frame, factor, g.pivot));
    } else {
      const angle = Math.atan2(p.world.y - g.center.y, p.world.x - g.center.x);
      let rotation = g.fill.rotation + degrees(angle - g.startAngle);
      if (p.shift) rotation = Math.round(rotation / ROTATE_STEP) * ROTATE_STEP;
      ctx.setCropFill({ ...g.fill, rotation: normalize(rotation) });
    }
  }

  up() {
    this.gesture = null;
  }

  cancel(ctx: ToolContext) {
    const g = this.gesture;
    if (!g) return false;
    this.gesture = null;
    ctx.setCropFill(g.fill);
    return true;
  }
}
