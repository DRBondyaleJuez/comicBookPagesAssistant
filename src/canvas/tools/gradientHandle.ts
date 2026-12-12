import type { FillTarget } from '@core/commands';
import { gradientReach, radialGradientCircle } from '@core/fill';
import { boundingBox, pageToShapeFrame, shapePointToPage } from '@core/geometry';
import { computePanels } from '@core/layout';
import {
  bleedRect,
  findElement,
  type Fill,
  type PageId,
  type Point,
  type Project,
  type SfxFill,
} from '@core/model';

/** Screen px within which a gradient handle can be grabbed. */
const GRAB_PX = 9;

export type GradientGrab = 'center' | 'radius';

/** The radial gradient of a fill: its colors, or the fade of its image. */
function radialOf(fill: Fill | SfxFill) {
  const g = fill.type === 'image' ? fill.image.fade : fill.type === 'gradient' ? fill : undefined;
  return g?.kind === 'radial' ? g : null;
}

/** A radial gradient shown with handles on the page, and the box it fills. */
export interface RadialHandle {
  pageId: PageId;
  target: FillTarget;
  fill: Fill;
  gradient: { center: Point; radius: number };
  box: { x: number; y: number; width: number; height: number; rotation: number };
}

/** The radial gradient of a target, or null when it has none (or is hidden or locked). */
export function radialHandleOf(project: Project, pageId: PageId, target: FillTarget): RadialHandle | null {
  const page = project.pages[pageId];
  if (!page) return null;
  const of = (fill: Fill | SfxFill, box: RadialHandle['box']): RadialHandle | null => {
    const gradient = radialOf(fill);
    return gradient && fill.type !== 'pattern' ? { pageId, target, fill, gradient, box } : null;
  };
  if (target.kind === 'background')
    return of(page.background, { ...bleedRect(project.settings), rotation: 0 });
  if (target.kind === 'panel') {
    const panel = page.layout.panels.find((p) => p.id === target.id);
    if (!panel || !radialOf(panel.fill)) return null;
    const shape = computePanels(page.layout, project.settings).find((s) => s.id === target.id);
    return shape ? of(panel.fill, { ...boundingBox(shape.polygon), rotation: 0 }) : null;
  }
  const e = findElement(page.elements, target.id)?.element;
  if (!e || !('fill' in e) || e.locked || !e.visible) return null;
  return of(e.fill, { x: e.x, y: e.y, width: e.width, height: e.height, rotation: e.rotation });
}

/** Where the handles are on the page: the center, and a point on the circle. */
export function radialHandlePoints(h: RadialHandle): { center: Point; edge: Point; radius: number } {
  const { radius } = radialGradientCircle(h.box, h.gradient);
  const center = shapePointToPage(h.box, h.gradient.center);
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

/** The fill with a handle of its gradient dragged to `world`. */
export function dragRadialHandle(h: RadialHandle, part: GradientGrab, world: Point): Fill {
  const change = part === 'radius' ? { radius: dragRadius(h, world) } : { center: dragCenter(h, world) };
  if (h.fill.type === 'gradient') return { ...h.fill, ...change };
  if (h.fill.type !== 'image' || !h.fill.image.fade) return h.fill;
  return { ...h.fill, image: { ...h.fill.image, fade: { ...h.fill.image.fade, ...change } } };
}

function dragRadius(h: RadialHandle, world: Point): number {
  const { center } = radialHandlePoints(h);
  return clamp(Math.hypot(world.x - center.x, world.y - center.y) / (gradientReach(h.box) || 1), 0.01, 4);
}

function dragCenter(h: RadialHandle, world: Point): Point {
  const local = pageToShapeFrame(h.box, world);
  const along = (v: number, start: number, size: number) =>
    size > 0 ? clamp((v - start) / size, -1, 2) : 0.5;
  return { x: along(local.x, h.box.x, h.box.width), y: along(local.y, h.box.y, h.box.height) };
}
