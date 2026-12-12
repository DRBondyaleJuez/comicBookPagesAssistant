import { pageToShapeFrame, shapePointToPage } from '@core/geometry';
import { findElement, type FxElement, type Point } from '@core/model';
import type { ToolContext } from './types';

/** Screen px within which the focus center handle can be grabbed. */
const GRAB_PX = 9;

export type FocusElement = FxElement & { effect: Extract<FxElement['effect'], { kind: 'focus' }> };

/** The single selected focus-lines effect whose center can be dragged, if any. */
export function selectedFocus(
  ctx: Pick<ToolContext, 'project' | 'pageId' | 'selection'>,
): FocusElement | null {
  if (ctx.selection.length !== 1 || !ctx.pageId) return null;
  const page = ctx.project.pages[ctx.pageId];
  const e = page ? findElement(page.elements, ctx.selection[0]!)?.element : undefined;
  return e?.type === 'fx' && e.effect.kind === 'focus' && !e.locked && e.visible ? (e as FocusElement) : null;
}

/** Where the focus center is on the page. */
export function focusCenter(e: FocusElement): Point {
  return shapePointToPage(e, e.effect.center);
}

export function focusGrabAt(e: FocusElement, world: Point, zoom: number): boolean {
  const c = focusCenter(e);
  return Math.hypot(c.x - world.x, c.y - world.y) * zoom <= GRAB_PX;
}

/** The normalized center for the handle dragged to `world` (kept inside the box). */
export function dragFocusCenter(e: FocusElement, world: Point): Point {
  const local = pageToShapeFrame(e, world);
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  return {
    x: e.width > 0 ? clamp((local.x - e.x) / e.width) : 0.5,
    y: e.height > 0 ? clamp((local.y - e.y) / e.height) : 0.5,
  };
}
