import {
  elementBounds,
  gridTargets,
  rectTargets,
  snapBox,
  type SnapResult,
  type SnapTarget,
} from '@core/geometry';
import {
  bleedRect,
  liveArea,
  pageRect,
  type Element,
  type ElementId,
  type Page,
  type Project,
  type Rect,
} from '@core/model';

/** Which kinds of lines a moving box snaps to. */
export interface SnapSettings {
  /** Master switch; holding Ctrl while dragging also disables snapping. */
  enabled: boolean;
  guides: boolean;
  grid: boolean;
  /** Trim, bleed and live-area edges and the page center. */
  page: boolean;
  /** Edges and centers of other elements. */
  elements: boolean;
}

export const DEFAULT_SNAP: SnapSettings = {
  enabled: true,
  guides: true,
  grid: true,
  page: true,
  elements: true,
};

/** Snap distance in screen pixels. */
export const SNAP_PX = 6;

export interface SnapContext {
  project: Project;
  page: Page;
  settings: SnapSettings;
  /** Elements being moved; they are not targets. */
  exclude: ReadonlySet<ElementId>;
  /** Grid spacing in mm when the grid is shown, otherwise null. */
  gridSpacing: number | null;
  /** Whether guides are shown (hidden guides do not snap). */
  guidesVisible: boolean;
  /** Elements to snap to instead of the page's top level (inside an open group). */
  candidates?: readonly Element[];
}

/** Every line a box can snap to on this page, apart from the grid (which depends on the box). */
export function snapTargets(ctx: SnapContext): SnapTarget[] {
  const { project, page, settings } = ctx;
  if (!settings.enabled) return [];
  const out: SnapTarget[] = [];
  if (settings.page) {
    out.push(...rectTargets(pageRect(project.settings), 'page'));
    out.push(...rectTargets(liveArea(project.settings), 'page'));
    if (project.settings.bleed > 0) {
      const b = bleedRect(project.settings);
      out.push(
        { axis: 'x', value: b.x, source: 'page' },
        { axis: 'x', value: b.x + b.width, source: 'page' },
        { axis: 'y', value: b.y, source: 'page' },
        { axis: 'y', value: b.y + b.height, source: 'page' },
      );
    }
  }
  if (settings.guides && ctx.guidesVisible) {
    for (const guides of [page.guides, project.guides]) {
      for (const value of guides.vertical) out.push({ axis: 'x', value, source: 'guide' });
      for (const value of guides.horizontal) out.push({ axis: 'y', value, source: 'guide' });
    }
  }
  if (settings.elements) {
    for (const e of ctx.candidates ?? page.elements) {
      if (ctx.exclude.has(e.id) || !e.visible) continue;
      out.push(...rectTargets(elementBounds(e), 'element', true));
    }
  }
  return out;
}

/** Snaps a moving box; `zoom` (px per mm) turns the screen threshold into mm. */
export function snapMovingBox(
  box: Rect,
  targets: readonly SnapTarget[],
  ctx: SnapContext,
  zoom: number,
): SnapResult {
  if (!ctx.settings.enabled) return { dx: 0, dy: 0, guides: [] };
  const all =
    ctx.settings.grid && ctx.gridSpacing
      ? [...targets, ...gridTargets(box, ctx.gridSpacing, bleedRect(ctx.project.settings))]
      : targets;
  return snapBox(box, all, SNAP_PX / zoom, pageRect(ctx.project.settings));
}
