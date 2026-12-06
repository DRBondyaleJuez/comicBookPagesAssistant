import { placeImage, placementCorners, rectCenter, rotatePoint, type Size } from '@core/geometry';
import type { ImageFill, ImageTarget, Point, Rect } from '@core/model';

/** An image being reframed in crop mode. */
export interface CropView {
  target: ImageTarget;
  /** Panel or element id, or 'background'. */
  targetId: string;
  /** The fill as currently previewed. */
  fill: ImageFill;
  /** The frame the fill covers, before the target's rotation. */
  frame: Rect;
  /** Rotation of the target (frame shapes can be rotated), degrees. */
  rotation: number;
}

/** Screen px from the image's top edge to the rotate handle. */
export const ROTATE_HANDLE_PX = 26;

export interface CropHandles {
  /** Image corners on the page: top-left, top-right, bottom-right, bottom-left. */
  corners: Point[];
  /** Middle of the top edge, where the rotate handle's stem starts. */
  topMid: Point;
  rotate: Point;
  /** Image center on the page. */
  center: Point;
}

/** Page positions of the crop handles of an image. */
export function cropHandles(
  crop: Pick<CropView, 'fill' | 'frame' | 'rotation'>,
  image: Size,
  zoom: number,
): CropHandles {
  const p = placeImage(crop.fill, image, crop.frame);
  const pivot = rectCenter(crop.frame);
  const toPage = (q: Point) => rotatePoint(q, pivot, crop.rotation);
  const corners = placementCorners(p).map(toPage);
  const [tl, tr] = corners as [Point, Point];
  const topMid = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 };
  const a = ((p.rotation + crop.rotation) * Math.PI) / 180;
  const d = ROTATE_HANDLE_PX / zoom;
  return {
    corners,
    topMid,
    rotate: { x: topMid.x + Math.sin(a) * d, y: topMid.y - Math.cos(a) * d },
    center: toPage({ x: p.cx, y: p.cy }),
  };
}

/** A page point in the frame's unrotated space (where fills are measured). */
export function toFrameSpace(crop: Pick<CropView, 'frame' | 'rotation'>, p: Point): Point {
  return crop.rotation ? rotatePoint(p, rectCenter(crop.frame), -crop.rotation) : p;
}
