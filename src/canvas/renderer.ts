import Konva from 'konva';
import type { DocumentStore } from '@core/commands';
import { computePanels } from '@core/layout';
import {
  bleedRect,
  liveArea,
  type Element,
  type ElementId,
  type Guides,
  type Page,
  type PageId,
  type Project,
} from '@core/model';
import { buildElement, fillColor } from './elements';
import type { View } from './viewport';

export interface OverlayOptions {
  trim: boolean;
  bleed: boolean;
  liveArea: boolean;
  safeArea: boolean;
  grid: boolean;
  /** Grid spacing in mm. */
  gridSpacing: number;
  centerLines: boolean;
  guides: boolean;
}

export interface CanvasColors {
  bleedTint: string;
  trim: string;
  live: string;
  safe: string;
  grid: string;
  center: string;
  guide: string;
  projectGuide: string;
  shadow: string;
}

export type GuideAxis = 'vertical' | 'horizontal';
export type GuideScope = 'page' | 'project';

export interface GuideChange {
  scope: GuideScope;
  axis: GuideAxis;
  index: number;
  /** New position in mm, or null when the guide was dragged back onto a ruler. */
  position: number | null;
}

export interface RendererOptions {
  /** Called when the user finishes dragging a guide. */
  onGuideChange?: (change: GuideChange) => void;
}

/** Inset of the safe area from the trim, in mm (at least the bleed). */
export const SAFE_INSET_MM = 5;
const GUIDE_EXTENT = 10000;

interface ElementNode {
  element: Element;
  node: Konva.Group;
}

/**
 * Draws one page of the document with Konva. World units are mm; every layer
 * shares the view transform. Element nodes are rebuilt only when their data
 * object changes (the store's structural sharing makes that a reference check).
 */
export class Renderer {
  readonly stage: Konva.Stage;
  private readonly layers: Record<'background' | 'below' | 'panels' | 'above' | 'overlays', Konva.Layer>;
  private readonly overlayGroup = new Konva.Group({ listening: false });
  private readonly guideGroup = new Konva.Group();
  private readonly previewGuide: Konva.Line = new Konva.Line({
    visible: false,
    listening: false,
    strokeScaleEnabled: false,
  });
  private readonly elementNodes = new Map<ElementId, ElementNode>();
  private readonly unsubscribe: () => void;

  private pageId: PageId | null = null;
  private view: View = { zoom: 1, x: 0, y: 0 };
  private overlays: OverlayOptions = {
    trim: true,
    bleed: true,
    liveArea: true,
    safeArea: false,
    grid: false,
    gridSpacing: 10,
    centerLines: false,
    guides: true,
  };
  private colors: CanvasColors = {
    bleedTint: 'rgba(255,92,108,0.5)',
    trim: 'rgba(255,92,108,0.8)',
    live: 'rgba(122,184,255,0.8)',
    safe: 'rgba(95,211,154,0.75)',
    grid: 'rgba(168,162,180,0.22)',
    center: 'rgba(242,193,78,0.7)',
    guide: '#19d3ff',
    projectGuide: '#d066ff',
    shadow: 'rgba(0,0,0,0.5)',
  };
  private interactive = true;

  /** Last rendered inputs, for change detection. */
  private last: { page?: Page; project?: Project; overlayKey?: string } = {};

  constructor(
    container: HTMLDivElement,
    private readonly store: DocumentStore,
    private readonly options: RendererOptions = {},
  ) {
    this.stage = new Konva.Stage({
      container,
      width: container.clientWidth || 1,
      height: container.clientHeight || 1,
    });
    this.layers = {
      background: new Konva.Layer({ listening: false }),
      below: new Konva.Layer(),
      panels: new Konva.Layer(),
      above: new Konva.Layer(),
      overlays: new Konva.Layer(),
    };
    for (const layer of Object.values(this.layers)) this.stage.add(layer);
    this.layers.overlays.add(this.overlayGroup, this.guideGroup, this.previewGuide);
    this.unsubscribe = store.subscribe(() => this.update());
  }

  destroy() {
    this.unsubscribe();
    this.stage.destroy();
    this.elementNodes.clear();
  }

  setSize(width: number, height: number) {
    this.stage.size({ width: Math.max(1, width), height: Math.max(1, height) });
  }

  setView(view: View) {
    const zoomChanged = view.zoom !== this.view.zoom;
    this.view = view;
    for (const layer of Object.values(this.layers)) {
      layer.scale({ x: view.zoom, y: view.zoom });
      layer.position({ x: view.x, y: view.y });
    }
    if (zoomChanged) this.drawOverlays(true);
    this.stage.batchDraw();
  }

  setPage(pageId: PageId | null) {
    if (pageId === this.pageId) return;
    this.pageId = pageId;
    this.clearElements();
    this.last = {};
    this.update();
  }

  setOverlays(overlays: OverlayOptions) {
    this.overlays = { ...overlays };
    this.drawOverlays(true);
    this.layers.overlays.batchDraw();
  }

  setColors(colors: CanvasColors) {
    this.colors = { ...colors };
    this.last = {};
    this.update();
  }

  /** Guides can be dragged only when interactive (not while panning with the hand tool). */
  setInteractive(interactive: boolean) {
    this.interactive = interactive;
    this.guideGroup.listening(interactive);
    this.guideGroup.getChildren().forEach((g) => g.draggable(interactive));
  }

  /** Shows a guide being dragged out of a ruler; null hides it. */
  setPreviewGuide(guide: { axis: GuideAxis; position: number } | null) {
    if (!guide) {
      this.previewGuide.visible(false);
    } else {
      const vertical = guide.axis === 'vertical';
      this.previewGuide.setAttrs({
        visible: true,
        x: vertical ? guide.position : 0,
        y: vertical ? 0 : guide.position,
        points: vertical ? [0, -GUIDE_EXTENT, 0, GUIDE_EXTENT] : [-GUIDE_EXTENT, 0, GUIDE_EXTENT, 0],
        stroke: this.colors.guide,
        strokeWidth: 1,
        dash: [4 / this.view.zoom, 3 / this.view.zoom],
      });
    }
    this.layers.overlays.batchDraw();
  }

  /** Re-renders whatever changed since the last call. */
  update() {
    const project = this.store.project;
    const page = this.pageId ? project.pages[this.pageId] : undefined;
    const prev = this.last;
    const settingsChanged = prev.project?.settings !== project.settings;

    if (!page) {
      this.clearElements();
      for (const layer of [this.layers.background, this.layers.panels]) layer.destroyChildren();
      this.overlayGroup.destroyChildren();
      this.guideGroup.destroyChildren();
      this.last = { project };
      this.stage.batchDraw();
      return;
    }

    if (settingsChanged || prev.page?.background !== page.background) this.drawBackground(project, page);
    if (settingsChanged || prev.page?.layout !== page.layout) this.drawPanels(project, page);
    if (prev.page?.elements !== page.elements) this.drawElements(page);
    if (settingsChanged || prev.page?.guides !== page.guides || prev.project?.guides !== project.guides) {
      this.last = { ...this.last, project, page };
      this.drawOverlays(true);
    }
    this.last = { ...this.last, project, page };
    this.stage.batchDraw();
  }

  // ---------- layers ----------

  private drawBackground(project: Project, page: Page) {
    const layer = this.layers.background;
    layer.destroyChildren();
    const b = bleedRect(project.settings);
    layer.add(
      new Konva.Rect({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        fill: page.background.type === 'color' ? page.background.color : '#ffffff',
        shadowColor: this.colors.shadow,
        shadowBlur: 24,
        shadowOffsetY: 6,
        shadowOpacity: 0.55,
        shadowForStrokeEnabled: false,
      }),
    );
  }

  private drawPanels(project: Project, page: Page) {
    const layer = this.layers.panels;
    layer.destroyChildren();
    const shapes = computePanels(page.layout, project.settings);
    for (const shape of shapes) {
      const panel = page.layout.panels.find((p) => p.id === shape.id);
      if (!panel) continue;
      layer.add(
        new Konva.Line({
          id: panel.id,
          name: 'panel',
          points: shape.polygon.flatMap((p) => [p.x, p.y]),
          closed: true,
          fill: fillColor(panel.fill),
          stroke: panel.border.width > 0 ? panel.border.color : undefined,
          strokeWidth: panel.border.width,
          dash: panel.border.dash.length ? panel.border.dash : undefined,
          lineJoin: 'miter',
        }),
      );
    }
  }

  private clearElements() {
    for (const { node } of this.elementNodes.values()) node.destroy();
    this.elementNodes.clear();
  }

  private drawElements(page: Page) {
    const seen = new Set<ElementId>();
    const order: Record<'below' | 'above', Konva.Group[]> = { below: [], above: [] };
    for (const element of page.elements) {
      seen.add(element.id);
      let entry = this.elementNodes.get(element.id);
      if (!entry || entry.element !== element) {
        entry?.node.destroy();
        entry = { element, node: buildElement(element) };
        this.elementNodes.set(element.id, entry);
      }
      order[element.zLayer].push(entry.node);
    }
    for (const [id, entry] of this.elementNodes) {
      if (!seen.has(id)) {
        entry.node.destroy();
        this.elementNodes.delete(id);
      }
    }
    for (const z of ['below', 'above'] as const) {
      const layer = this.layers[z];
      order[z].forEach((node, i) => {
        if (node.getLayer() !== layer) node.moveTo(layer);
        node.zIndex(i);
      });
    }
  }

  /** Overlays have constant screen-pixel strokes and dashes, so they are redrawn on zoom. */
  private drawOverlays(force = false) {
    const project = this.last.project ?? this.store.project;
    const page = this.pageId ? project.pages[this.pageId] : undefined;
    const key = JSON.stringify([this.view.zoom, this.overlays, this.colors]);
    if (!force && key === this.last.overlayKey) return;
    this.last.overlayKey = key;

    const group = this.overlayGroup;
    group.destroyChildren();
    this.guideGroup.destroyChildren();
    if (!page) return;

    const s = project.settings;
    const z = this.view.zoom;
    const px = (n: number) => n / z;
    const line = { strokeWidth: 1, strokeScaleEnabled: false, listening: false } as const;
    const o = this.overlays;

    if (o.grid && o.gridSpacing > 0 && s.width / o.gridSpacing < 2000) {
      const points: number[][] = [];
      for (let x = o.gridSpacing; x < s.width; x += o.gridSpacing) points.push([x, 0, x, s.height]);
      for (let y = o.gridSpacing; y < s.height; y += o.gridSpacing) points.push([0, y, s.width, y]);
      group.add(
        new Konva.Shape({
          ...line,
          stroke: this.colors.grid,
          sceneFunc(ctx, shape) {
            ctx.beginPath();
            for (const [x1, y1, x2, y2] of points) {
              ctx.moveTo(x1!, y1!);
              ctx.lineTo(x2!, y2!);
            }
            ctx.strokeShape(shape);
          },
        }),
      );
    }

    if (o.bleed && s.bleed > 0) {
      const b = bleedRect(s);
      group.add(
        new Konva.Shape({
          listening: false,
          fill: this.colors.bleedTint,
          opacity: 0.35,
          // Even-odd leaves the trim area unfilled.
          fillRule: 'evenodd',
          sceneFunc(ctx, shape) {
            ctx.beginPath();
            ctx.rect(b.x, b.y, b.width, b.height);
            ctx.rect(0, 0, s.width, s.height);
            ctx.closePath();
            ctx.fillShape(shape);
          },
        }),
      );
    }

    if (o.safeArea) {
      const inset = Math.max(SAFE_INSET_MM, s.bleed);
      group.add(
        new Konva.Rect({
          ...line,
          x: inset,
          y: inset,
          width: Math.max(0, s.width - inset * 2),
          height: Math.max(0, s.height - inset * 2),
          stroke: this.colors.safe,
          dash: [px(1), px(3)],
        }),
      );
    }

    if (o.liveArea) {
      const l = liveArea(s);
      group.add(
        new Konva.Rect({
          ...line,
          x: l.x,
          y: l.y,
          width: l.width,
          height: l.height,
          stroke: this.colors.live,
          dash: [px(4), px(3)],
        }),
      );
    }

    if (o.centerLines) {
      group.add(
        new Konva.Line({
          ...line,
          points: [s.width / 2, 0, s.width / 2, s.height],
          stroke: this.colors.center,
          dash: [px(6), px(4)],
        }),
        new Konva.Line({
          ...line,
          points: [0, s.height / 2, s.width, s.height / 2],
          stroke: this.colors.center,
          dash: [px(6), px(4)],
        }),
      );
    }

    if (o.trim) {
      group.add(
        new Konva.Rect({ ...line, x: 0, y: 0, width: s.width, height: s.height, stroke: this.colors.trim }),
      );
    }

    if (o.guides) {
      this.addGuides(project.guides, 'project', this.colors.projectGuide);
      this.addGuides(page.guides, 'page', this.colors.guide);
    }
  }

  private addGuides(guides: Guides, scope: GuideScope, color: string) {
    for (const axis of ['vertical', 'horizontal'] as const) {
      guides[axis].forEach((position, index) => {
        const vertical = axis === 'vertical';
        const guide = new Konva.Line({
          name: 'guide',
          x: vertical ? position : 0,
          y: vertical ? 0 : position,
          points: vertical ? [0, -GUIDE_EXTENT, 0, GUIDE_EXTENT] : [-GUIDE_EXTENT, 0, GUIDE_EXTENT, 0],
          stroke: color,
          strokeWidth: 1,
          strokeScaleEnabled: false,
          hitStrokeWidth: 8,
          draggable: this.interactive,
          dash: scope === 'project' ? [6 / this.view.zoom, 3 / this.view.zoom] : undefined,
        });
        guide.setAttr('guide', { scope, axis, index });
        guide.dragBoundFunc(function (this: Konva.Node, pos) {
          const abs = this.absolutePosition();
          return vertical ? { x: pos.x, y: abs.y } : { x: abs.x, y: pos.y };
        });
        guide.on('mouseenter', () => {
          this.stage.container().style.cursor = vertical ? 'ew-resize' : 'ns-resize';
        });
        guide.on('mouseleave', () => {
          this.stage.container().style.cursor = '';
        });
        guide.on('dragend', () => {
          const abs = guide.absolutePosition();
          const removed = vertical ? abs.x < 0 : abs.y < 0;
          const raw = vertical ? guide.x() : guide.y();
          this.options.onGuideChange?.({
            scope,
            axis,
            index,
            position: removed ? null : Math.round(raw * 10) / 10,
          });
          // Redraw from the document so the guide reflects the committed state.
          this.drawOverlays(true);
          this.layers.overlays.batchDraw();
        });
        this.guideGroup.add(guide);
      });
    }
  }
}
