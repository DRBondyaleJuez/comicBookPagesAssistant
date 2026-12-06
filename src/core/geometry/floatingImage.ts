import type { ImageElement, ImageFill, ImageMask, Point, Rect } from '../model';
import { rotatePoint } from './align';
import { coverScale, placeImage, type ImagePlacement, type Size } from './imageFill';
import { clockwise } from './vec';

/** New floating images fit within this share of the page's width and height. */
export const FLOATING_IMAGE_SHARE = 0.5;

/** Size (mm) of a new floating image: its natural size at `dpi`, scaled down to fit within `max`. */
export function floatingImageSize(image: Size, dpi: number, max: Size): Size {
  const width = (image.width / dpi) * 25.4;
  const height = (image.height / dpi) * 25.4;
  const k = Math.min(1, max.width / width, max.height / height);
  return { width: width * k, height: height * k };
}

/**
 * The frame a floating image's fill is laid out in: the box's width with the
 * image's proportions, centered on the box. Drawing then stretches it
 * vertically to the box, so an unlocked image can be squashed.
 */
export function floatingImageFrame(box: Rect, image: Size): Rect {
  const height = (box.width * image.height) / image.width;
  return { x: box.x, y: box.y + box.height / 2 - height / 2, width: box.width, height };
}

/** Where a floating image's picture lands on the page (its height is approximate when stretched). */
export function floatingImagePlacement(e: ImageElement, image: Size): ImagePlacement {
  const frame = floatingImageFrame(e, image);
  const p = placeImage(e.image, image, frame);
  const center = { x: e.x + e.width / 2, y: e.y + e.height / 2 };
  const stretch = e.height / frame.height;
  const local = { x: p.cx, y: center.y + (p.cy - center.y) * stretch };
  const c = rotatePoint(local, center, e.rotation);
  return { ...p, cx: c.x, cy: c.y, height: p.height * stretch, rotation: e.rotation + p.rotation };
}

const normalizeAngle = (deg: number) => {
  const a = ((((deg + 180) % 360) + 360) % 360) - 180;
  return Object.is(a, -0) ? 0 : a;
};

/**
 * The fill transform that shows an image where `placement` says, inside
 * `frame` (rotated by `frameRotation` around its center).
 */
export function fillForPlacement(
  image: Size,
  frame: Rect,
  placement: ImagePlacement,
  frameRotation = 0,
): Pick<ImageFill, 'offsetX' | 'offsetY' | 'scale' | 'rotation' | 'flipX' | 'flipY'> {
  const fc = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  const c = rotatePoint({ x: placement.cx, y: placement.cy }, fc, -frameRotation);
  return {
    offsetX: (c.x - fc.x) / frame.width,
    offsetY: (c.y - fc.y) / frame.height,
    scale: placement.width / image.width / coverScale(image, frame),
    rotation: normalizeAngle(placement.rotation - frameRotation),
    flipX: placement.flipX,
    flipY: placement.flipY,
  };
}

type Box = Rect & { rotation: number };
const centerOf = (e: Box) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });

/** A page point in an element's normalized box coordinates (0..1 inside the box). */
export function toElementUnit(e: Box, p: Point): Point {
  const q = rotatePoint(p, centerOf(e), -e.rotation);
  return { x: (q.x - e.x) / e.width, y: (q.y - e.y) / e.height };
}

/** A normalized box point back on the page. */
export function fromElementUnit(e: Box, q: Point): Point {
  return rotatePoint({ x: e.x + q.x * e.width, y: e.y + q.y * e.height }, centerOf(e), e.rotation);
}

/**
 * The break-out mask for a floating image over a panel: the panel area stays
 * visible, and so does everything beyond the panel's top edge ('above') or
 * bottom edge ('below'); the rest is erased.
 */
export function breakOutMask(e: Box, panel: readonly Point[], side: ImageMask['side'] = 'above'): ImageMask {
  const keep = panel.map((p) => toElementUnit(e, p));
  // The line sits where the panel's top (or bottom) edge crosses the image's
  // vertical center line, so slanted panel borders get a sensible default.
  const ys: number[] = [];
  keep.forEach((a, i) => {
    const b = keep[(i + 1) % keep.length]!;
    if ((a.x - 0.5) * (b.x - 0.5) > 0 || a.x === b.x) return;
    ys.push(a.y + ((0.5 - a.x) / (b.x - a.x)) * (b.y - a.y));
  });
  const candidates = ys.length ? ys : keep.map((q) => q.y);
  return { keep, line: side === 'above' ? Math.min(...candidates) : Math.max(...candidates), side };
}

/**
 * The visible region of a masked image as polygons in unrotated page mm,
 * all running the same way so a nonzero clip shows their union.
 */
export function maskRegions(box: Rect, mask: ImageMask): Point[][] {
  const at = (q: Point) => ({ x: box.x + q.x * box.width, y: box.y + q.y * box.height });
  const keep = clockwise(mask.keep.map(at));
  const margin = Math.max(box.width, box.height);
  const line = box.y + mask.line * box.height;
  const top = mask.side === 'above' ? box.y - margin : line;
  const bottom = mask.side === 'above' ? line : box.y + box.height + margin;
  if (bottom <= top) return [keep];
  const left = box.x - margin;
  const right = box.x + box.width + margin;
  const half = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
  return [keep, clockwise(half)];
}
