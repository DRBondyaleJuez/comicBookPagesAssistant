/**
 * Page content as Konva nodes: the sheet, panels, elements and balloon links.
 * The editor renderer and the export renderer both build pages from these, so
 * an export looks exactly like the canvas.
 */
import Konva from 'konva';
import { fillSampleColor, opaqueColor } from '@core/fill';
import { boundingBox, pageToShapeFrame } from '@core/geometry';
import { computePanels, panelOutlines } from '@core/layout';
import { letteringArea } from '@core/lettering';
import {
  bleedRect,
  type BalloonElement,
  type Element,
  type ElementId,
  type LayoutGraph,
  type Page,
  type Point,
  type Project,
  type ProjectSettings,
} from '@core/model';
import { drawBalloonBridge } from './balloons';
import { buildElement, fillProps, tracePolygon, type ElementLook } from './elements';
import { panelShadowNode } from './fx';
import { nativeContext, paintImageFill, type ImageResolver } from './images';

export interface SheetOptions {
  /** Drop shadow under the sheet (the editor's "paper on a desk" look). */
  shadow?: string | null;
  /** Leave the paper and page color or gradient out (transparent exports); a background image still draws. */
  transparent?: boolean;
}

/** The page sheet over the bleed area: white paper, then its color, gradient, tone or image. */
export function sheetNodes(
  settings: ProjectSettings,
  page: Page,
  images: ImageResolver | undefined,
  options: SheetOptions = {},
): Konva.Shape[] {
  const b = bleedRect(settings);
  const bg = page.background;
  const nodes: Konva.Shape[] = [];
  if (!options.transparent || options.shadow) {
    nodes.push(
      new Konva.Rect({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        listening: false,
        // White paper, so translucent colors and gradients mix with it.
        fill: options.transparent ? undefined : '#ffffff',
        ...(options.shadow
          ? {
              shadowColor: options.shadow,
              shadowBlur: 24,
              shadowOffsetY: 6,
              shadowOpacity: 0.55,
              shadowForStrokeEnabled: false,
            }
          : {}),
      }),
    );
  }
  if (!options.transparent && bg.type !== 'image' && bg.type !== 'none') {
    nodes.push(new Konva.Rect({ ...b, listening: false, ...fillProps(bg, { ...b, x: 0, y: 0 }) }));
  }
  if (bg.type === 'image') {
    nodes.push(
      new Konva.Shape({
        ...b,
        listening: false,
        sceneFunc(ctx) {
          const n = nativeContext(ctx as unknown as { _context: unknown });
          n.save();
          n.beginPath();
          n.rect(0, 0, b.width, b.height);
          n.clip();
          paintImageFill(n, images, 'background', bg.image, { ...b, x: 0, y: 0 });
          n.restore();
        },
      }),
    );
  }
  return nodes;
}

/** Panel fills and borders (and inner borders) of a layout. */
export function panelNodes(
  layout: LayoutGraph,
  settings: ProjectSettings,
  images: ImageResolver | undefined,
): Konva.Shape[] {
  const nodes: Konva.Shape[] = [];
  // Shadows go under every panel, so none falls on a neighbour's border.
  const shadows: Konva.Shape[] = [];
  for (const shape of computePanels(layout, settings)) {
    const panel = layout.panels.find((p) => p.id === shape.id);
    if (!panel) continue;
    const { outer, radius, inner, innerRadius } = panelOutlines(panel, shape.polygon);
    const { width, color, dash } = panel.border;
    const image = panel.fill.type === 'image' ? panel.fill.image : null;
    const frame = boundingBox(shape.polygon);
    if (panel.shadow) {
      shadows.push(
        panelShadowNode((ctx) => {
          tracePolygon(ctx as unknown as Konva.Context, outer, radius, false);
        }, panel.shadow),
      );
    }
    nodes.push(
      new Konva.Shape({
        id: panel.id,
        name: 'panel',
        listening: false,
        ...(image ? {} : fillProps(panel.fill, frame)),
        stroke: width > 0 ? color : undefined,
        strokeWidth: width,
        strokeEnabled: width > 0,
        dash: dash.length ? dash : undefined,
        lineJoin: radius > 0 || panel.borderEffect.rough > 0 ? 'round' : 'miter',
        sceneFunc(ctx, node) {
          tracePolygon(ctx, outer, radius);
          if (image) {
            // The image is clipped to the panel; the border draws over it.
            const n = nativeContext(ctx as unknown as { _context: unknown });
            n.save();
            n.clip();
            paintImageFill(n, images, panel.id, image, frame);
            n.restore();
            tracePolygon(ctx, outer, radius);
          }
          ctx.fillStrokeShape(node);
        },
      }),
    );
    if (inner) {
      nodes.push(
        new Konva.Shape({
          name: 'panel-inner',
          listening: false,
          stroke: color,
          strokeWidth: Math.max(width * 0.5, 0.15),
          dash: dash.length ? dash : undefined,
          lineJoin: 'round',
          sceneFunc(ctx, node) {
            tracePolygon(ctx, inner, innerRadius);
            ctx.strokeShape(node);
          },
        }),
      );
    }
  }
  return [...shadows, ...nodes];
}

/** The descriptions of empty panels, as a reminder while planning. The editor shows them; exports don't. */
export function panelNoteNodes(layout: LayoutGraph, settings: ProjectSettings, color: string): Konva.Text[] {
  const notes = new Map(
    layout.panels.filter((p) => p.fill.type === 'none' && p.notes.trim()).map((p) => [p.id, p.notes.trim()]),
  );
  if (!notes.size) return [];
  return computePanels(layout, settings).flatMap((shape) => {
    const text = notes.get(shape.id);
    if (!text) return [];
    const area = letteringArea(shape.polygon);
    return [
      new Konva.Text({
        ...area,
        name: 'panel-note',
        listening: false,
        text,
        fill: color,
        opacity: 0.5,
        fontFamily: 'Inter, system-ui, sans-serif',
        fontStyle: 'italic',
        fontSize: Math.min(4, Math.max(2, Math.min(area.width, area.height) / 10)),
        lineHeight: 1.3,
        align: 'center',
        verticalAlign: 'middle',
        wrap: 'word',
        ellipsis: true,
      }),
    ];
  });
}

/** The look elements are built with: gutter and paper for knockouts, images for fills. */
export function pageLook(page: Page, images: ImageResolver | undefined): ElementLook {
  return {
    gutter: page.layout.gutter,
    paper: opaqueColor(fillSampleColor(page.background) ?? '#ffffff'),
    images,
  };
}

/** Panel outlines by id, for clipping. */
export function panelPolygons(layout: LayoutGraph, settings: ProjectSettings): Map<string, Point[]> {
  return new Map(computePanels(layout, settings).map((s) => [s.id, s.polygon] as const));
}

/**
 * Cuts a balloon or text in "clip" mode, or an effect clipped to a panel, by
 * the outline of its panel (or removes the cut). The node draws in the element's unrotated frame.
 */
export function applyPanelClip(node: Konva.Group, e: Element, panels: () => Map<string, Point[]>) {
  const panelId =
    (e.type === 'balloon' || e.type === 'text') && e.containment === 'clip'
      ? e.containerPanelId
      : e.type === 'fx'
        ? e.clipPanelId
        : null;
  const polygon = panelId ? panels().get(panelId) : undefined;
  if (!polygon) {
    if (node.clipFunc()) node.clipFunc(undefined as never);
    return;
  }
  const local = polygon.map((p) => pageToShapeFrame(e, p));
  node.clipFunc((ctx) => {
    ctx.beginPath();
    local.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  });
}

/** Linked balloon pairs that are both visible. */
export function balloonLinks(page: Page): [BalloonElement, BalloonElement][] {
  const balloons = new Map<ElementId, BalloonElement>();
  for (const e of page.elements) if (e.type === 'balloon') balloons.set(e.id, e);
  const pairs: [BalloonElement, BalloonElement][] = [];
  for (const from of balloons.values()) {
    const to = from.link ? balloons.get(from.link.to) : undefined;
    if (to && from.visible && to.visible) pairs.push([from, to]);
  }
  return pairs;
}

/** The bridge drawn between two linked balloons. */
export function bridgeNode(from: BalloonElement, to: BalloonElement): Konva.Shape {
  return new Konva.Shape({
    name: 'balloon-bridge',
    listening: false,
    opacity: Math.min(from.opacity, to.opacity),
    sceneFunc(ctx) {
      drawBalloonBridge(nativeContext(ctx as unknown as { _context: unknown }), from, to);
    },
  });
}

/**
 * Inserts each link's bridge just above the higher of its two balloons.
 * `nodeOf` gives the balloon nodes; `isAbove` says which are in the upper layer.
 */
export function addBridges(
  page: Page,
  nodeOf: (id: ElementId) => Konva.Group | undefined,
  isAbove: (node: Konva.Group) => boolean,
): Konva.Shape[] {
  const bridges: Konva.Shape[] = [];
  for (const [from, to] of balloonLinks(page)) {
    const a = nodeOf(from.id);
    const b = nodeOf(to.id);
    if (!a || !b) continue;
    const up = (n: Konva.Group) => (isAbove(n) ? 1 : 0);
    const top = up(a) !== up(b) ? (up(a) ? a : b) : a.zIndex() > b.zIndex() ? a : b;
    const bridge = bridgeNode(from, to);
    top.getParent()!.add(bridge);
    bridge.zIndex(top.zIndex() + 1);
    bridges.push(bridge);
  }
  return bridges;
}

/**
 * The whole page as one group in page mm, ready to draw: sheet, elements
 * below the panels, panels, elements above, balloon links and clips. Hidden
 * elements stay hidden.
 */
export function buildPageScene(
  project: Pick<Project, 'settings'>,
  page: Page,
  images: ImageResolver | undefined,
  options: SheetOptions = {},
): Konva.Group {
  const root = new Konva.Group({ listening: false });
  const below = new Konva.Group({ listening: false });
  const panels = new Konva.Group({ listening: false });
  const above = new Konva.Group({ listening: false });
  root.add(below, panels, above);
  for (const node of sheetNodes(project.settings, page, images, options)) below.add(node);
  for (const node of panelNodes(page.layout, project.settings, images)) panels.add(node);
  const look = pageLook(page, images);
  const nodes = new Map<ElementId, Konva.Group>();
  let polygons: Map<string, Point[]> | null = null;
  const polygonsOf = () => (polygons ??= panelPolygons(page.layout, project.settings));
  for (const e of page.elements) {
    const node = buildElement(e, look);
    node.listening(false);
    (e.zLayer === 'above' ? above : below).add(node);
    nodes.set(e.id, node);
    applyPanelClip(node, e, polygonsOf);
  }
  addBridges(
    page,
    (id) => nodes.get(id),
    (n) => n.getParent() === above,
  );
  return root;
}
