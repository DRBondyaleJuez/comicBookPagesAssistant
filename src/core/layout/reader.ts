import { boundingBox } from '../geometry/vec';
import { liveArea, pageRect, type Page, type ProjectSettings, type Rect } from '../model';
import { computePanels } from './style';
import { panelReadingOrder } from './templates';

/** Space kept around a panel in the guided view, in mm. */
export const GUIDED_PADDING = 3;

/**
 * The guided-view frames of a page: each panel's box in reading order, padded
 * a little and kept on the page. A page with one panel (a splash) has none:
 * it is only ever shown whole.
 */
export function guidedFrames(page: Page, settings: ProjectSettings, padding = GUIDED_PADDING): Rect[] {
  if (page.layout.panels.length < 2) return [];
  const order = panelReadingOrder(page.layout, liveArea(settings), settings.readingDirection);
  const shapes = new Map(computePanels(page.layout, settings).map((s) => [s.id, s]));
  const trim = pageRect(settings);
  return order.flatMap((id) => {
    const shape = shapes.get(id);
    if (!shape) return [];
    const b = boundingBox(shape.polygon);
    const x1 = Math.max(trim.x, b.x - padding);
    const y1 = Math.max(trim.y, b.y - padding);
    const x2 = Math.min(trim.x + trim.width, b.x + b.width + padding);
    const y2 = Math.min(trim.y + trim.height, b.y + b.height + padding);
    return x2 > x1 && y2 > y1 ? [{ x: x1, y: y1, width: x2 - x1, height: y2 - y1 }] : [];
  });
}

/** Scale and offset that fit `rect` (mm) centered in a `screen` (px) with `margin` px around it. */
export function fitTransform(
  rect: Rect,
  screen: { width: number; height: number },
  margin = 0,
): { scale: number; x: number; y: number } {
  const scale = Math.max(
    1e-6,
    Math.min((screen.width - margin * 2) / rect.width, (screen.height - margin * 2) / rect.height),
  );
  return {
    scale,
    x: (screen.width - rect.width * scale) / 2 - rect.x * scale,
    y: (screen.height - rect.height * scale) / 2 - rect.y * scale,
  };
}

/**
 * A place in the reader: `index` is a page (single and guided) or a spread
 * (double); `frame` is a guided-view panel, or -1 for the whole page.
 */
export interface ReaderPosition {
  index: number;
  frame: number;
}

/**
 * The next or previous place. In the guided view each page shows whole first,
 * then panel by panel; going back into a page lands on its last panel.
 * Null at either end.
 */
export function stepReader(
  pos: ReaderPosition,
  delta: 1 | -1,
  count: number,
  framesOf: (index: number) => number = () => 0,
): ReaderPosition | null {
  const frames = framesOf(pos.index);
  if (delta === 1) {
    if (pos.frame + 1 < frames) return { index: pos.index, frame: pos.frame + 1 };
    return pos.index + 1 < count ? { index: pos.index + 1, frame: -1 } : null;
  }
  if (pos.frame > -1) return { index: pos.index, frame: pos.frame - 1 };
  if (pos.index === 0) return null;
  return { index: pos.index - 1, frame: framesOf(pos.index - 1) - 1 };
}
