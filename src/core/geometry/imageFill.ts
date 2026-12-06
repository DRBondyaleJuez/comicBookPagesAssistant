import type { ImageFill, Point, Rect } from '../model';
import { rotatePoint } from './align';

export interface Size {
  width: number;
  height: number;
}

/** Where an image fill lands: its center, drawn size (mm), rotation and flips. */
export interface ImagePlacement {
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
}

/** Zoom limits relative to "cover". */
export const MIN_IMAGE_SCALE = 0.05;
export const MAX_IMAGE_SCALE = 40;

/** Millimetres per image pixel when the image just covers the frame. */
export function coverScale(image: Size, frame: Size): number {
  return Math.max(frame.width / image.width, frame.height / image.height);
}

/** The fill scale at which the whole image just fits inside the frame ("contain"). */
export function containFillScale(image: Size, frame: Size): number {
  return Math.min(frame.width / image.width, frame.height / image.height) / coverScale(image, frame);
}

export function placeImage(fill: ImageFill, image: Size, frame: Rect): ImagePlacement {
  const s = coverScale(image, frame) * fill.scale;
  return {
    cx: frame.x + frame.width / 2 + fill.offsetX * frame.width,
    cy: frame.y + frame.height / 2 + fill.offsetY * frame.height,
    width: image.width * s,
    height: image.height * s,
    rotation: fill.rotation,
    flipX: fill.flipX,
    flipY: fill.flipY,
  };
}

/** Corners of a placed image (top-left, top-right, bottom-right, bottom-left), rotation applied. */
export function placementCorners(p: ImagePlacement): Point[] {
  const c = { x: p.cx, y: p.cy };
  const w = p.width / 2;
  const h = p.height / 2;
  return [
    { x: p.cx - w, y: p.cy - h },
    { x: p.cx + w, y: p.cy - h },
    { x: p.cx + w, y: p.cy + h },
    { x: p.cx - w, y: p.cy + h },
  ].map((q) => rotatePoint(q, c, p.rotation));
}

/** Moves the image by a distance in frame space (mm). */
export function panImage(fill: ImageFill, frame: Size, delta: Point): ImageFill {
  return {
    ...fill,
    offsetX: fill.offsetX + delta.x / frame.width,
    offsetY: fill.offsetY + delta.y / frame.height,
  };
}

/** Zooms the image by `factor`, keeping the frame point `pivot` where it is. */
export function scaleImageAround(
  fill: ImageFill,
  image: Size,
  frame: Rect,
  factor: number,
  pivot: Point,
): ImageFill {
  const scale = Math.min(MAX_IMAGE_SCALE, Math.max(MIN_IMAGE_SCALE, fill.scale * factor));
  const k = scale / fill.scale;
  const p = placeImage(fill, image, frame);
  const cx = pivot.x + (p.cx - pivot.x) * k;
  const cy = pivot.y + (p.cy - pivot.y) * k;
  return {
    ...fill,
    scale,
    offsetX: (cx - frame.x - frame.width / 2) / frame.width,
    offsetY: (cy - frame.y - frame.height / 2) / frame.height,
  };
}

/** Cover: fills the frame, centered, keeping rotation and flips. */
export function coverImage(fill: ImageFill): ImageFill {
  return { ...fill, scale: 1, offsetX: 0, offsetY: 0 };
}

/** Contain: the whole image fits inside the frame, centered. */
export function containImage(fill: ImageFill, image: Size, frame: Size): ImageFill {
  return { ...fill, scale: containFillScale(image, frame), offsetX: 0, offsetY: 0 };
}

export function centerImage(fill: ImageFill): ImageFill {
  return { ...fill, offsetX: 0, offsetY: 0 };
}

/** Back to the initial cover fit, unrotated and unflipped. */
export function resetImage(fill: ImageFill): ImageFill {
  return { ...fill, scale: 1, offsetX: 0, offsetY: 0, rotation: 0, flipX: false, flipY: false };
}
