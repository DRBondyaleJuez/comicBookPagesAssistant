import type { Point, Rect } from '@core/model';

/** Maps world mm to screen px: screen = world * zoom + (x, y). */
export interface View {
  /** Screen px per mm. */
  zoom: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export function worldToScreen(view: View, p: Point): Point {
  return { x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y };
}

export function screenToWorld(view: View, p: Point): Point {
  return { x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom };
}

export function clampZoom(zoom: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, zoom));
}

/** Changes the zoom while keeping the world point under `anchor` (screen px) fixed. */
export function zoomAt(view: View, anchor: Point, zoom: number): View {
  const world = screenToWorld(view, anchor);
  return { zoom, x: anchor.x - world.x * zoom, y: anchor.y - world.y * zoom };
}

/** Fits a world rectangle inside the screen, centered, leaving `margin` px around it. */
export function fitRect(rect: Rect, screen: Size, margin: number): View {
  const zoom = Math.max(
    1e-3,
    Math.min((screen.width - margin * 2) / rect.width, (screen.height - margin * 2) / rect.height),
  );
  return centerOn(rect, screen, zoom);
}

/** Fits a rectangle's width; the top of the rectangle sits `margin` px below the screen top. */
export function fitWidth(rect: Rect, screen: Size, margin: number): View {
  const zoom = Math.max(1e-3, (screen.width - margin * 2) / rect.width);
  return { zoom, x: (screen.width - rect.width * zoom) / 2 - rect.x * zoom, y: margin - rect.y * zoom };
}

export function centerOn(rect: Rect, screen: Size, zoom: number): View {
  return {
    zoom,
    x: (screen.width - rect.width * zoom) / 2 - rect.x * zoom,
    y: (screen.height - rect.height * zoom) / 2 - rect.y * zoom,
  };
}

/**
 * Keeps at least `keep` px of the content on screen so the page can't be panned away.
 */
export function constrainPan(view: View, content: Rect, screen: Size, keep = 80): View {
  const left = content.x * view.zoom + view.x;
  const top = content.y * view.zoom + view.y;
  const right = left + content.width * view.zoom;
  const bottom = top + content.height * view.zoom;
  let { x, y } = view;
  if (right < keep) x += keep - right;
  if (left > screen.width - keep) x -= left - (screen.width - keep);
  if (bottom < keep) y += keep - bottom;
  if (top > screen.height - keep) y -= top - (screen.height - keep);
  return { zoom: view.zoom, x, y };
}
