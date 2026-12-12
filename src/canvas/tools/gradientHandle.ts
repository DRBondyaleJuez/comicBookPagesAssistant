import type { FillTarget } from '@core/commands';
import { gradientReach, radialGradientCircle } from '@core/fill';
import { boundingBox, pageToShapeFrame, shapePointToPage } from '@core/geometry';
import { computePanels } from '@core/layout';
import {
  bleedRect,
  findElement,
  type GradientFill,
  type PageId,
  type Point,
  type Project,
} from '@core/model';

/** Screen px within which a gradient handle can be grabbed. */
const GRAB_PX = 9;

export type GradientGrab = 'center' | 'radius';

/** A radial gradient shown with handles on the page, and the box it fills. */
export interface RadialHandle {
  pageId: PageId;
  target: FillTarget;
  fill: GradientFill;
  box: { x: number; y: number; width: number; height: number; rotation: number };
}

/** The radial gradient of a target, or null when it has none (or is hidden or locked). */
export function radialHandleOf(project: Project, pageId: PageId, target: FillTarget): RadialHandle | null {
  const page = project.pages[pageId];
  if (!page) return null;
  const of = (fill: { type: string }, box: RadialHandle['box']): RadialHandle | null =>
    fill.type === 'gradient' && (fill as GradientFill).kind === 'radial'
      ? { pageId, target, fill: fill as GradientFill, box }
      : null;
  if (target.kind === 'background')
    return of(page.background, { ...bleedRect(project.settings), rotation: 0 });
  if (target.kind === 'panel') {
    const panel = page.layout.panels.find((p) => p.id === target.id);
    if (panel?.fill.type !== 'gradient') return null;
    const shape = computePanels(page.layout, project.settings).find((s) => s.id === target.id);
    return shape ? of(panel.fill, { ...boundingBox(shape.polygon), rotation: 0 }) : null;
  }
  const e = findElement(page.elements, target.id)?.element;
  if (!e || !('fill' in e) || e.locked || !e.visible) return null;
  return of(e.fill, { x: e.x, y: e.y, width: e.width, height: e.height, rotation: e.rotation });
}

/** Where the handles are on the page: the center, and a point on the circle. */
export function radialHandlePoints(h: RadialHandle): { center: Point; edge: Point; radius: number } {
  const { radius } = radialGradientCircle(h.box, h.fill);
  const center = shapePointToPage(h.box, h.fill.center);
  const a = (h.box.rotation * Math.PI) / 180;
  return { center, radius, edge: { x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius } };
}

export function radialGrabAt(h: RadialHandle, world: Point, zoom: number): GradientGrab | null {
  const { center, edge } = radialHandlePoints(h);
  const near = (p: Point) => Math.hypot(p.x - world.x, p.y - world.y) * zoom <= GRAB_PX;
  return near(edge) ? 'radius' : near(center) ? 'center' : null;
}

const round = (v: number) => Math.round(v * 1000) / 1000;
const clamp = (v: number, min: number, max: number) => round(Math.min(max, Math.max(min, v)));

/** The gradient with a handle dragged to `world`. */
export function dragRadialHandle(h: RadialHandle, part: GradientGrab, world: Point): GradientFill {
  if (part === 'radius') {
    const { center } = radialHandlePoints(h);
    const reach = gradientReach(h.box) || 1;
    return {
      ...h.fill,
      radius: clamp(Math.hypot(world.x - center.x, world.y - center.y) / reach, 0.01, 4),
    };
  }
  const local = pageToShapeFrame(h.box, world);
  const along = (v: number, start: number, size: number) =>
    size > 0 ? clamp((v - start) / size, -1, 2) : 0.5;
  return {
    ...h.fill,
    center: { x: along(local.x, h.box.x, h.box.width), y: along(local.y, h.box.y, h.box.height) },
  };
}
