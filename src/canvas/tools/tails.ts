import { bendForHandle, tailHandles } from '@core/balloons';
import { balloonHasTails, findElement, type BalloonElement, type Point, type Tail } from '@core/model';
import type { ToolContext } from './types';

/** Screen px within which a tail handle can be grabbed. */
const GRAB_PX = 8;

export interface TailGrab {
  index: number;
  part: 'tip' | 'bend';
}

/** The single selected balloon whose tails can be dragged, if any. */
export function selectedBalloon(
  ctx: Pick<ToolContext, 'project' | 'pageId' | 'selection'>,
): BalloonElement | null {
  if (ctx.selection.length !== 1 || !ctx.pageId) return null;
  const page = ctx.project.pages[ctx.pageId];
  const e = page ? findElement(page.elements, ctx.selection[0]!)?.element : undefined;
  return e?.type === 'balloon' && !e.locked && e.visible && balloonHasTails(e.kind) ? e : null;
}

/** The tail handle under a page point; tips win over bend handles. */
export function tailGrabAt(e: BalloonElement, world: Point, zoom: number): TailGrab | null {
  let best: (TailGrab & { d: number }) | null = null;
  tailHandles(e).forEach((h, index) => {
    for (const part of ['tip', 'bend'] as const) {
      const d = Math.hypot(h[part].x - world.x, h[part].y - world.y) * zoom;
      if (d <= GRAB_PX && (!best || d < best.d - (part === 'tip' ? 1 : 0))) best = { index, part, d };
    }
  });
  if (!best) return null;
  const { index, part } = best as TailGrab;
  return { index, part };
}

/** The tails after dragging one handle of `original` to `world`. */
export function dragTail(original: BalloonElement, grab: TailGrab, world: Point): Tail[] {
  return original.tails.map((t, i) => {
    if (i !== grab.index) return t;
    if (grab.part === 'tip') {
      return { ...t, tip: { x: Math.round(world.x * 100) / 100, y: Math.round(world.y * 100) / 100 } };
    }
    return { ...t, bend: bendForHandle(original, t, world) };
  });
}
