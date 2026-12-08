import Konva from 'konva';
import type { DocumentStore } from '@core/commands';
import {
  boundingBox,
  fromElementUnit,
  pageToShapeFrame,
  type PathNode,
  type SnapGuide,
} from '@core/geometry';
import { computeLayout, computePanels, panelOutlines } from '@core/layout';
import {
  bleedRect,
  findElement,
  liveArea,
  type BalloonElement,
  type EdgeId,
  type Element,
  type ElementId,
  type Guides,
  type LayoutGraph,
  type NodeId,
  type Page,
  type PanelId,
  type PageId,
  type ImageTarget,
  type Point,
  type ShapeElement,
  type Project,
  type Rect,
} from '@core/model';
import { cropHandles, type CropView } from './cropHandles';
import { buildElement, fillColor, tracePolygon, traceShape, type ElementLook } from './elements';
import {
  ImageLoader,
  nativeContext,
  paintImageFill,
  type ImageResolver,
  type ImageUrlResolver,
} from './images';
import { screenToWorld, worldToScreen, type View } from './viewport';
import { fontsOf, fontsReady, installTextMeasurer, loadFonts, onFontsLoaded } from './text';
import { drawBalloonBridge } from './balloons';
import { resetSfxFallbacks } from './sfx';
import { getFontOutlines } from '@services/fonts';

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
  /** Reading-order numbers on panels and lettering. */
  readingOrder: boolean;
}

/** Reading-order numbers to draw (page mm). */
export interface ReadingBadges {
  panels: { id: string; label: string; at: { x: number; y: number } }[];
  lettering: { id: string; label: string; at: { x: number; y: number } }[];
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
  /** Selection handles, marquee and smart guides. */
  selection: string;
  smartGuide: string;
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

/** New geometry of one element after a transformer drag, in page mm. */
export interface ElementTransform {
  id: ElementId;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export type HitResult =
  | { kind: 'element'; id: ElementId; locked: boolean; layer: 'below' | 'above' }
  | { kind: 'transformer' }
  | { kind: 'guide' }
  | null;

/** Panels and dividers to highlight on the canvas. */
export interface LayoutHighlight {
  hoverPanel: PanelId | null;
  hoverEdge: EdgeId | null;
  panels: readonly PanelId[];
  edges: readonly EdgeId[];
  /** Node handles to show: every node, or the listed ones. */
  nodes?: 'all' | readonly NodeId[];
  hoverNode?: NodeId | null;
  /** A node being dragged to a place the layout refuses (drawn in red). */
  invalidNode?: NodeId | null;
}

/** A shape being drawn, or the points of the shape being edited. */
export interface ShapePreview {
  /** The shape as it would be created, drawn as an outline. */
  shape?: ShapeElement | null;
  /** Anchors and Bézier handles in page mm. */
  nodes?: readonly PathNode[];
  /** Rubber band from the last anchor while drawing. */
  cursor?: Point | null;
  /** The cursor is on the first anchor: a click closes the shape. */
  closing?: boolean;
  /** Anchor index to highlight. */
  active?: number | null;
}

/** The tail handles of the selected balloon, in page mm. */
export interface BalloonHandles {
  tails: readonly { tip: Point; bend: Point }[];
  /** Handle being dragged or hovered. */
  active?: { index: number; part: 'tip' | 'bend' } | null;
}

/** The divider path being drawn with the line tool. */
export interface LinePreview {
  points: readonly Point[];
  /** Where the next point would go (snapped), or null. */
  cursor: Point | null;
  /** What the cursor point attaches to. */
  attach: 'node' | 'border' | 'edge' | 'free' | null;
  invalid?: boolean;
}

/** A divider cut being previewed by the split tool, with an error flag. */
export interface SplitPreview {
  a: Point;
  b: Point;
  invalid?: boolean;
}

export interface RendererOptions {
  /** Called when the user finishes dragging a guide. */
  onGuideChange?: (change: GuideChange) => void;
  /** Called once when a resize or rotation with the handles ends. */
  onTransformEnd?: (changes: ElementTransform[]) => void;
  /**
   * Snaps a point dragged by a resize handle (page mm). Return the snapped point
   * and the smart guides to show; called only for unrotated selections.
   */
  snapPoint?: (point: Point, ids: ElementId[]) => { point: Point; guides: SnapGuide[] } | null;
  /** Formats a length in mm for distance labels. */
  formatLength?: (mm: number) => string;
}

/** Inset of the safe area from the trim, in mm (at least the bleed). */
export const SAFE_INSET_MM = 5;
const GUIDE_EXTENT = 10000;

interface ElementNode {
  element: Element;
  node: Konva.Group;
  /** Page context the node was built with (gutter and paper color). */
  look?: string;
}

/**
 * Draws one page of the document with Konva. World units are mm; every layer
 * shares the view transform. Element nodes are rebuilt only when their data
 * object changes (the store's structural sharing makes that a reference check).
 */
export class Renderer {
  readonly stage: Konva.Stage;
  /**
   * Page content shares one canvas (below elements, panels, above elements as
   * groups) so blend modes mix with everything underneath.
   */
  private readonly content = new Konva.Layer();
  private readonly layers: Record<'below' | 'panels' | 'above', Konva.Group> & { overlays: Konva.Layer };
  /** The page sheet, at the bottom of the "below" layer (Konva prefers few layers). */
  private readonly backgroundGroup = new Konva.Group({ listening: false });
  private readonly overlayGroup = new Konva.Group({ listening: false });
  /** Break-out mask of the selected floating image: kept area and line. */
  private readonly maskGroup = new Konva.Group({ listening: false });
  private readonly guideGroup = new Konva.Group();
  private readonly previewGuide: Konva.Line = new Konva.Line({
    visible: false,
    listening: false,
    strokeScaleEnabled: false,
  });
  private readonly elementNodes = new Map<ElementId, ElementNode>();
  /** Every element node, nested ones included, rebuilt with the elements. */
  private nodeIndex = new Map<ElementId, ElementNode>();
  /** Bridges between linked balloons, rebuilt with the elements. */
  private bridges: Konva.Shape[] = [];
  private readonly hoverRect: Konva.Rect = new Konva.Rect({
    visible: false,
    listening: false,
    strokeWidth: 1.5,
    strokeScaleEnabled: false,
  });
  private hoverId: ElementId | null = null;
  private isolatedId: ElementId | null = null;
  private readonly unsubscribe: () => void;
  private readonly unsubscribeFonts: () => void;
  /** The text being edited in place; its canvas text is hidden under the editor. */
  private editingTextId: ElementId | null = null;
  private readonly interaction = new Konva.Layer();
  private readonly transformer: Konva.Transformer;
  private readonly smartGroup = new Konva.Group({ listening: false });
  private readonly layoutGroup = new Konva.Group({ listening: false });
  private highlight: LayoutHighlight = { hoverPanel: null, hoverEdge: null, panels: [], edges: [] };
  private splitPreview: SplitPreview | null = null;
  private linePreview: LinePreview | null = null;
  private shapePreview: ShapePreview | null = null;
  private shapeHandles: ShapePreview | null = null;
  private balloonHandles: BalloonHandles | null = null;
  /** Elements changed since the hit canvas was last drawn. */
  private hitStale = false;
  private imageLoader: ImageLoader | null = null;
  /** An image being reframed: drawn with its preview fill, a ghost and handles. */
  private crop: CropView | null = null;
  /** Where a dragged image would land. */
  private dropTarget: ImageTarget | null = null;
  private readonly imageGroup = new Konva.Group({ listening: false });
  private readonly images: ImageResolver = {
    asset: (id) => this.store.project.assets[id] ?? null,
    source: (id, adjustments) => {
      const asset = this.store.project.assets[id];
      if (!asset || !this.imageLoader) return null;
      return adjustments?.length
        ? this.imageLoader.getAdjusted(asset.hash, adjustments, asset.width)
        : this.imageLoader.get(asset.hash);
    },
    fill: (targetId, fill) => (this.crop && this.crop.targetId === targetId ? this.crop.fill : fill),
  };
  /** A layout shown instead of the page's while a divider is dragged. */
  private layoutPreview: LayoutGraph | null = null;
  private readonly marquee: Konva.Rect = new Konva.Rect({
    visible: false,
    listening: false,
    strokeWidth: 1,
    strokeScaleEnabled: false,
    opacity: 1,
  });
  private selectedIds: ElementId[] = [];
  /** Node positions before a move preview, to restore if nothing is committed. */
  private previewOrigin: Map<ElementId, Point> | null = null;
  private smartGuides: SnapGuide[] = [];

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
    readingOrder: false,
  };
  private readingBadges: ReadingBadges | null = null;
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
    selection: '#ff6a45',
    smartGuide: '#ff3d8b',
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
      below: new Konva.Group(),
      panels: new Konva.Group(),
      above: new Konva.Group(),
      overlays: new Konva.Layer(),
    };
    this.content.add(this.layers.below, this.layers.panels, this.layers.above);
    this.stage.add(this.content, this.layers.overlays);
    this.layers.below.add(this.backgroundGroup);
    this.layers.overlays.add(
      this.overlayGroup,
      this.imageGroup,
      this.maskGroup,
      this.layoutGroup,
      this.guideGroup,
      this.previewGuide,
      this.hoverRect,
      this.smartGroup,
      this.marquee,
    );
    // Handles live in an unscaled layer so they keep their screen size at any zoom.
    this.transformer = new Konva.Transformer({
      rotateEnabled: true,
      keepRatio: false,
      flipEnabled: false,
      ignoreStroke: true,
      rotationSnaps: [0, 90, 180, 270],
      rotationSnapTolerance: 3,
      anchorSize: 9,
      anchorCornerRadius: 2,
      rotateAnchorOffset: 24,
      padding: 0,
      boundBoxFunc: (oldBox, newBox) =>
        Math.abs(newBox.width) < 2 || Math.abs(newBox.height) < 2 ? oldBox : newBox,
    });
    this.transformer.anchorDragBoundFunc((_old, next) => this.snapAnchor(next));
    this.transformer.on('transformend', () => this.finishTransform());
    this.interaction.add(this.transformer);
    this.stage.add(this.interaction);
    this.applyColors();
    this.unsubscribe = store.subscribe(() => this.update());
    installTextMeasurer();
    // New font metrics: rebuild every text node.
    const unsubscribeWebFonts = onFontsLoaded(() => {
      resetSfxFallbacks();
      this.redrawText();
    });
    const unsubscribeOutlines = getFontOutlines().onLoad(() => this.redrawText());
    this.unsubscribeFonts = () => {
      unsubscribeWebFonts();
      unsubscribeOutlines();
    };
  }

  destroy() {
    this.unsubscribe();
    this.unsubscribeFonts();
    this.imageLoader?.dispose();
    this.stage.destroy();
    this.elementNodes.clear();
  }

  /** Where image bytes come from; image fills show placeholders until this is set. */
  setImageSource(resolve: ImageUrlResolver) {
    this.imageLoader?.dispose();
    this.imageLoader = new ImageLoader(resolve, () => this.stage.batchDraw());
    this.stage.batchDraw();
  }

  /** Shows an image being reframed (crop mode); null ends it. */
  setCrop(crop: CropView | null) {
    this.crop = crop;
    this.drawImageOverlay();
    this.stage.batchDraw();
  }

  /** Highlights where a dragged image would land; null clears it. */
  setDropTarget(target: ImageTarget | null) {
    const same =
      target === this.dropTarget ||
      (!!target &&
        !!this.dropTarget &&
        target.kind === this.dropTarget.kind &&
        (target.kind === 'background' || target.id === (this.dropTarget as { id: string }).id));
    if (same) return;
    this.dropTarget = target;
    this.drawImageOverlay();
  }

  setSize(width: number, height: number) {
    this.stage.size({ width: Math.max(1, width), height: Math.max(1, height) });
  }

  setView(view: View) {
    const zoomChanged = view.zoom !== this.view.zoom;
    this.view = view;
    for (const layer of [this.content, this.layers.overlays]) {
      layer.scale({ x: view.zoom, y: view.zoom });
      layer.position({ x: view.x, y: view.y });
    }
    if (zoomChanged) {
      this.drawImageOverlay();
      this.drawMaskGuide();
      this.drawOverlays(true);
      this.drawSmartGuides();
      this.drawLayoutOverlay();
    }
    this.fitAnchors();
    this.transformer.forceUpdate();
    this.stage.batchDraw();
  }

  setPage(pageId: PageId | null) {
    if (pageId === this.pageId) return;
    this.pageId = pageId;
    this.layoutPreview = null;
    this.splitPreview = null;
    this.linePreview = null;
    this.clearElements();
    this.selectedIds = [];
    this.transformer.nodes([]);
    this.last = {};
    this.update();
  }

  setOverlays(overlays: OverlayOptions) {
    this.overlays = { ...overlays };
    this.drawOverlays(true);
    this.layers.overlays.batchDraw();
  }

  /** The reading-order numbers shown when that overlay is on. */
  setReadingBadges(badges: ReadingBadges | null) {
    this.readingBadges = badges;
    this.drawOverlays(true);
    this.layers.overlays.batchDraw();
  }

  setColors(colors: CanvasColors) {
    this.colors = { ...colors };
    this.applyColors();
    this.last = {};
    this.update();
  }

  private applyColors() {
    this.transformer.setAttrs({
      borderStroke: this.colors.selection,
      anchorStroke: this.colors.selection,
      anchorFill: '#ffffff',
    });
    this.marquee.setAttrs({ stroke: this.colors.selection, fill: this.colors.selection, opacity: 1 });
  }

  /** Rebuilds the element nodes (fonts finished loading). */
  private redrawText() {
    const page = this.pageId ? this.store.project.pages[this.pageId] : undefined;
    if (!page) return;
    this.clearElements();
    this.drawElements(page);
    this.attachTransformer();
    this.stage.batchDraw();
  }

  /** Hides an element's canvas text while it is edited in place; null shows it again. */
  setEditingText(id: ElementId | null) {
    this.editingTextId = id;
    this.applyEditingText();
    this.stage.batchDraw();
  }

  private applyEditingText() {
    for (const { node, element } of this.nodeIndex.values()) {
      if (element.type !== 'text' && element.type !== 'balloon') continue;
      node.findOne('.text-content')?.visible(element.id !== this.editingTextId);
    }
  }

  // ---------- selection & interaction ----------

  /** Attaches the transform handles to these top-level elements. */
  setSelection(ids: readonly ElementId[]) {
    this.selectedIds = [...ids];
    this.attachTransformer();
    this.interaction.batchDraw();
  }

  private attachTransformer() {
    const entries = this.selectedIds
      .map((id) => this.nodeIndex.get(id))
      .filter((e): e is ElementNode => !!e && e.node.visible());
    const locked = entries.some((e) => e.element.locked);
    this.transformer.nodes(entries.map((e) => e.node));
    this.transformer.setAttrs({ resizeEnabled: !locked, rotateEnabled: !locked });
    this.fitAnchors();
    this.transformer.forceUpdate();
    this.drawMaskGuide();
  }

  /**
   * Small selections (on screen) drop their side handles so the corners stay
   * apart and the middle stays clickable (double-click to type, drag to move).
   */
  private fitAnchors() {
    const nodes = this.transformer.nodes();
    if (!nodes.length) return;
    // Screen size of the selection (client rects include the zoom).
    const rects = nodes.map((n) => n.getClientRect({ skipShadow: true, skipStroke: true }));
    const width = Math.max(...rects.map((r) => r.x + r.width)) - Math.min(...rects.map((r) => r.x));
    const height = Math.max(...rects.map((r) => r.y + r.height)) - Math.min(...rects.map((r) => r.y));
    const SMALL = 36;
    this.transformer.enabledAnchors([
      'top-left',
      'top-right',
      'bottom-left',
      'bottom-right',
      ...(height < SMALL ? [] : ['middle-left', 'middle-right']),
      ...(width < SMALL ? [] : ['top-center', 'bottom-center']),
    ]);
  }

  /** Shows what a selected floating image's break-out mask keeps. */
  private drawMaskGuide() {
    this.maskGroup.destroyChildren();
    const only = this.selectedIds.length === 1 ? this.nodeIndex.get(this.selectedIds[0]!) : undefined;
    const e = only?.element;
    if (e?.type !== 'image' || !e.mask || !only!.node.visible()) {
      this.layers.overlays.batchDraw();
      return;
    }
    const z = this.view.zoom;
    const flat = (pts: Point[]) => pts.flatMap((p) => [p.x, p.y]);
    const keep = e.mask.keep.map((q) => fromElementUnit(e, q));
    const line = [
      fromElementUnit(e, { x: -0.05, y: e.mask.line }),
      fromElementUnit(e, { x: 1.05, y: e.mask.line }),
    ];
    this.maskGroup.add(
      new Konva.Line({
        points: flat(keep),
        closed: true,
        stroke: this.colors.selection,
        strokeWidth: 1 / z,
        dash: [4 / z, 3 / z],
        opacity: 0.8,
      }),
      new Konva.Line({ points: flat(line), stroke: this.colors.selection, strokeWidth: 2 / z }),
    );
    this.layers.overlays.batchDraw();
  }

  /**
   * What is under a point in stage (screen) coordinates. Elements are reported
   * at the level of `container` (a group being edited) or the top level; hits
   * outside the container count as nothing.
   */
  hitTest(screen: Point, container: ElementId | null = null): HitResult {
    // The hit canvas is redrawn with the next frame; a click can arrive before
    // it (the browser may hold frames back after a big DOM change).
    if (this.hitStale) {
      this.hitStale = false;
      for (const layer of this.stage.getLayers()) if (layer.isListening()) layer.drawHit();
    }
    const shape = this.stage.getIntersection(screen);
    if (!shape) return null;
    let node: Konva.Node | null = shape;
    while (node) {
      if (node === this.transformer) return { kind: 'transformer' };
      if (node.name() === 'guide') return { kind: 'guide' };
      const parent: Konva.Node | null = node.getParent();
      const atLevel = container
        ? parent?.id() === container
        : parent === this.layers.below || parent === this.layers.above;
      if (node.name() === 'element' && atLevel) {
        const entry = this.nodeIndex.get(node.id() as ElementId);
        const layer = this.layers.below.isAncestorOf(node) ? 'below' : 'above';
        return entry ? { kind: 'element', id: entry.element.id, locked: entry.element.locked, layer } : null;
      }
      node = parent;
    }
    return null;
  }

  /** Dims everything outside the group being edited; null shows everything normally. */
  setIsolation(groupId: ElementId | null) {
    this.isolatedId = groupId;
    this.applyIsolation();
    this.stage.batchDraw();
  }

  private applyIsolation() {
    const group = this.isolatedId ? this.nodeIndex.get(this.isolatedId)?.node : undefined;
    for (const { node, element } of this.nodeIndex.values()) {
      const inside = !group || node === group || node.isAncestorOf(group) || group.isAncestorOf(node);
      node.opacity(inside ? element.opacity : element.opacity * 0.25);
    }
  }

  /** Moves the given elements' nodes by (dx, dy) mm without touching the document. */
  previewMove(ids: readonly ElementId[], dx: number, dy: number) {
    if (!this.previewOrigin) {
      this.previewOrigin = new Map();
      for (const id of ids) {
        const node = this.nodeIndex.get(id)?.node;
        if (node) this.previewOrigin.set(id, node.position());
      }
    }
    for (const [id, origin] of this.previewOrigin) {
      this.nodeIndex.get(id)?.node.position({ x: origin.x + dx, y: origin.y + dy });
    }
    this.transformer.forceUpdate();
    this.stage.batchDraw();
  }

  /** Ends a move preview, putting nodes back unless the document already replaced them. */
  endPreview() {
    if (this.previewOrigin) {
      for (const [id, origin] of this.previewOrigin) this.nodeIndex.get(id)?.node.position(origin);
    }
    this.previewOrigin = null;
    this.transformer.forceUpdate();
    this.stage.batchDraw();
  }

  /** Panels and dividers to outline (hover and selection). */
  setLayoutHighlight(highlight: LayoutHighlight) {
    this.highlight = { ...highlight, panels: [...highlight.panels], edges: [...highlight.edges] };
    this.drawLayoutOverlay();
    this.layers.overlays.batchDraw();
  }

  /** Shows the split tool's cut line; null hides it. */
  setSplitPreview(preview: SplitPreview | null) {
    this.splitPreview = preview;
    this.drawLayoutOverlay();
    this.layers.overlays.batchDraw();
  }

  /** Shows a shape being drawn; null hides it. */
  setShapePreview(preview: ShapePreview | null) {
    this.shapePreview = preview;
    this.drawLayoutOverlay();
    this.layers.overlays.batchDraw();
  }

  /** Shows the anchors and handles of the shape whose points are being edited; null hides them. */
  setShapeHandles(handles: ShapePreview | null) {
    this.shapeHandles = handles;
    this.drawLayoutOverlay();
    this.layers.overlays.batchDraw();
  }

  /** Shows the tip and bend handles of a balloon's tails; null hides them. */
  setBalloonHandles(handles: BalloonHandles | null) {
    this.balloonHandles = handles;
    this.drawLayoutOverlay();
    this.layers.overlays.batchDraw();
  }

  private drawBalloonHandles(h: BalloonHandles) {
    const z = this.view.zoom;
    const color = this.colors.selection;
    h.tails.forEach((t, index) => {
      const on = (part: 'tip' | 'bend') => h.active?.index === index && h.active.part === part;
      this.layoutGroup.add(
        new Konva.Circle({
          name: 'tail-bend',
          x: t.bend.x,
          y: t.bend.y,
          radius: (on('bend') ? 4.5 : 3.5) / z,
          fill: on('bend') ? color : '#ffffff',
          stroke: color,
          strokeWidth: 1.25,
          strokeScaleEnabled: false,
        }),
        new Konva.Circle({
          name: 'tail-tip',
          x: t.tip.x,
          y: t.tip.y,
          radius: (on('tip') ? 6 : 5) / z,
          fill: color,
          stroke: '#ffffff',
          strokeWidth: 1.5,
          strokeScaleEnabled: false,
        }),
      );
    });
  }

  /** Shows the line tool's path; null hides it. */
  setLinePreview(preview: LinePreview | null) {
    this.linePreview = preview;
    this.drawLayoutOverlay();
    this.layers.overlays.batchDraw();
  }

  /** Draws panels from `layout` instead of the page's (live divider drags); null goes back. */
  previewLayout(layout: LayoutGraph | null) {
    this.layoutPreview = layout;
    const project = this.store.project;
    const page = this.pageId ? project.pages[this.pageId] : undefined;
    if (page) this.drawPanels(project, page);
    this.drawLayoutOverlay();
    this.stage.batchDraw();
  }

  private currentLayout(): LayoutGraph | null {
    if (this.layoutPreview) return this.layoutPreview;
    const page = this.pageId ? this.store.project.pages[this.pageId] : undefined;
    return page?.layout ?? null;
  }

  private drawLayoutOverlay() {
    const group = this.layoutGroup;
    group.destroyChildren();
    const layout = this.currentLayout();
    if (!layout) return;
    const settings = this.store.project.settings;
    const { positions } = computeLayout(layout, liveArea(settings));
    const panels = computePanels(layout, settings);
    const z = this.view.zoom;
    const color = this.colors.selection;
    const outline = (id: PanelId, width: number, dash?: number[]) => {
      const shape = panels.find((p) => p.id === id);
      if (!shape) return;
      group.add(
        new Konva.Line({
          points: shape.polygon.flatMap((p) => [p.x, p.y]),
          closed: true,
          stroke: color,
          strokeWidth: width,
          strokeScaleEnabled: false,
          dash,
        }),
      );
    };
    const { hoverPanel, hoverEdge, panels: selectedPanels, edges: selectedEdges } = this.highlight;
    if (hoverPanel && !selectedPanels.includes(hoverPanel)) outline(hoverPanel, 1, [4 / z, 3 / z]);
    for (const id of selectedPanels) outline(id, 2);

    const divider = (id: EdgeId, selected: boolean) => {
      const edge = layout.edges.find((e) => e.id === id);
      const a = edge && positions.get(edge.a);
      const b = edge && positions.get(edge.b);
      if (!a || !b) return;
      group.add(
        new Konva.Line({
          points: [a.x, a.y, b.x, b.y],
          stroke: color,
          strokeWidth: selected ? 2.5 : 1.5,
          strokeScaleEnabled: false,
        }),
      );
      const size = (selected ? 10 : 8) / z;
      group.add(
        new Konva.Rect({
          x: (a.x + b.x) / 2 - size / 2,
          y: (a.y + b.y) / 2 - size / 2,
          width: size,
          height: size,
          cornerRadius: 2 / z,
          fill: '#ffffff',
          stroke: color,
          strokeWidth: 1.5,
          strokeScaleEnabled: false,
        }),
      );
    };
    if (hoverEdge && !selectedEdges.includes(hoverEdge)) divider(hoverEdge, false);
    for (const id of selectedEdges) divider(id, true);

    this.drawNodeHandles(layout, positions);
    this.drawLinePreview();
    if (this.shapeHandles) this.drawShapePreview(this.shapeHandles);
    if (this.balloonHandles) this.drawBalloonHandles(this.balloonHandles);
    if (this.shapePreview) this.drawShapePreview(this.shapePreview);

    const cut = this.splitPreview;
    if (cut) {
      const stroke = cut.invalid ? this.colors.trim : color;
      group.add(
        new Konva.Line({
          points: [cut.a.x, cut.a.y, cut.b.x, cut.b.y],
          stroke,
          strokeWidth: 1.5,
          strokeScaleEnabled: false,
          dash: [5 / z, 3 / z],
        }),
      );
      for (const p of [cut.a, cut.b]) {
        group.add(
          new Konva.Circle({
            x: p.x,
            y: p.y,
            radius: 3.5 / z,
            fill: '#ffffff',
            stroke,
            strokeWidth: 1.5,
            strokeScaleEnabled: false,
          }),
        );
      }
    }
  }

  /** Node glyphs: square for corners, diamond for T-junctions, circle for border anchors. */
  private drawNodeHandles(layout: LayoutGraph, positions: Map<NodeId, Point>) {
    const { nodes, hoverNode, invalidNode } = this.highlight;
    if (!nodes) return;
    const ids = nodes === 'all' ? layout.nodes.map((n) => n.id) : nodes;
    for (const id of ids) {
      const node = layout.nodes.find((n) => n.id === id);
      const p = positions.get(id);
      if (!node || !p) continue;
      this.layoutGroup.add(
        nodeGlyph(node.constraint.type, p, this.view.zoom, {
          stroke: id === invalidNode ? this.colors.trim : this.colors.selection,
          fill: node.locked ? this.colors.selection : '#ffffff',
          large: id === hoverNode || id === invalidNode,
        }),
      );
    }
  }

  /** The drop-target highlight and the crop ghost and handles. */
  private drawImageOverlay() {
    const group = this.imageGroup;
    group.destroyChildren();
    const z = this.view.zoom;
    const color = this.colors.selection;
    const project = this.store.project;
    const page = this.pageId ? project.pages[this.pageId] : undefined;
    const target = this.dropTarget;
    if (target && page) {
      const style = { stroke: color, strokeWidth: 3, strokeScaleEnabled: false, listening: false };
      const tint = { fill: color, opacity: 0.14, listening: false };
      if (target.kind === 'background') {
        const b = bleedRect(project.settings);
        group.add(new Konva.Rect({ ...b, ...tint }), new Konva.Rect({ ...b, ...style }));
      } else if (target.kind === 'panel') {
        const shape = computePanels(page.layout, project.settings).find((s) => s.id === target.id);
        if (shape) {
          const points = shape.polygon.flatMap((q) => [q.x, q.y]);
          group.add(
            new Konva.Line({ points, closed: true, ...tint }),
            new Konva.Line({ points, closed: true, ...style }),
          );
        }
      } else {
        const found = findElement(page.elements, target.id)?.element;
        if (found?.type === 'shape') {
          const cx = found.x + found.width / 2;
          const cy = found.y + found.height / 2;
          const at = { x: cx, y: cy, offsetX: cx, offsetY: cy, rotation: found.rotation };
          for (const look of [tint, style]) {
            group.add(
              new Konva.Shape({
                ...at,
                ...look,
                sceneFunc(ctx, node) {
                  traceShape(ctx, found);
                  ctx.fillStrokeShape(node);
                },
              }),
            );
          }
        }
      }
    }

    const crop = this.crop;
    const asset = crop ? project.assets[crop.fill.assetId] : undefined;
    if (crop && asset) {
      const images = this.images;
      const pivot = { x: crop.frame.x + crop.frame.width / 2, y: crop.frame.y + crop.frame.height / 2 };
      // The whole image, faint, so the parts outside the frame show.
      group.add(
        new Konva.Shape({
          listening: false,
          sceneFunc(ctx) {
            const n = nativeContext(ctx as unknown as { _context: unknown });
            n.save();
            n.translate(pivot.x, pivot.y);
            n.rotate((crop.rotation * Math.PI) / 180);
            n.translate(-pivot.x, -pivot.y);
            paintImageFill(n, images, crop.targetId, crop.fill, crop.frame, 0.38);
            n.restore();
          },
        }),
      );
      const h = cropHandles(crop, asset, z);
      const line = { stroke: color, strokeWidth: 1.5, strokeScaleEnabled: false, listening: false };
      group.add(
        new Konva.Line({
          points: h.corners.flatMap((q) => [q.x, q.y]),
          closed: true,
          ...line,
          dash: [6 / z, 4 / z],
        }),
        new Konva.Line({ points: [h.topMid.x, h.topMid.y, h.rotate.x, h.rotate.y], ...line }),
        new Konva.Circle({ x: h.rotate.x, y: h.rotate.y, radius: 5 / z, fill: '#ffffff', ...line }),
      );
      const size = 9 / z;
      for (const q of h.corners) {
        group.add(
          new Konva.Rect({
            x: q.x - size / 2,
            y: q.y - size / 2,
            width: size,
            height: size,
            fill: '#ffffff',
            ...line,
          }),
        );
      }
    }
    this.layers.overlays.batchDraw();
  }

  private drawShapePreview(preview: ShapePreview) {
    const z = this.view.zoom;
    const color = this.colors.selection;
    const group = this.layoutGroup;
    const shape = preview.shape;
    if (shape) {
      const cx = shape.x + shape.width / 2;
      const cy = shape.y + shape.height / 2;
      group.add(
        new Konva.Shape({
          x: cx,
          y: cy,
          offsetX: cx,
          offsetY: cy,
          rotation: shape.rotation,
          stroke: color,
          strokeWidth: 1.5,
          strokeScaleEnabled: false,
          dash: [5 / z, 3 / z],
          sceneFunc(ctx, node) {
            traceShape(ctx, shape);
            ctx.strokeShape(node);
          },
        }),
      );
    }
    const nodes = preview.nodes ?? [];
    const last = nodes.at(-1);
    if (last && preview.cursor) {
      group.add(
        new Konva.Line({
          points: [last.p.x, last.p.y, preview.cursor.x, preview.cursor.y],
          stroke: color,
          strokeWidth: 1,
          strokeScaleEnabled: false,
          dash: [4 / z, 3 / z],
        }),
      );
    }
    nodes.forEach((n, i) => {
      for (const h of [n.in, n.out]) {
        if (!h) continue;
        group.add(
          new Konva.Line({
            points: [n.p.x, n.p.y, h.x, h.y],
            stroke: color,
            strokeWidth: 1,
            strokeScaleEnabled: false,
          }),
          new Konva.Circle({
            x: h.x,
            y: h.y,
            radius: 3 / z,
            fill: '#ffffff',
            stroke: color,
            strokeWidth: 1,
            strokeScaleEnabled: false,
          }),
        );
      }
      const big = (i === 0 && preview.closing) || i === preview.active;
      const size = (big ? 9 : 7) / z;
      group.add(
        new Konva.Rect({
          x: n.p.x - size / 2,
          y: n.p.y - size / 2,
          width: size,
          height: size,
          fill: big ? color : '#ffffff',
          stroke: color,
          strokeWidth: 1,
          strokeScaleEnabled: false,
        }),
      );
    });
  }

  private drawLinePreview() {
    const line = this.linePreview;
    if (!line) return;
    const z = this.view.zoom;
    const stroke = line.invalid ? this.colors.trim : this.colors.selection;
    const pts = line.cursor ? [...line.points, line.cursor] : [...line.points];
    if (pts.length >= 2) {
      this.layoutGroup.add(
        new Konva.Line({
          points: pts.flatMap((p) => [p.x, p.y]),
          stroke,
          strokeWidth: 1.5,
          strokeScaleEnabled: false,
          dash: [5 / z, 3 / z],
          lineJoin: 'round',
        }),
      );
    }
    for (const p of line.points) {
      this.layoutGroup.add(
        new Konva.Circle({ x: p.x, y: p.y, radius: 3 / z, fill: stroke, strokeEnabled: false }),
      );
    }
    if (line.cursor && line.attach) {
      const kind = line.attach === 'edge' ? 'edge' : line.attach === 'border' ? 'border' : 'free';
      this.layoutGroup.add(
        nodeGlyph(kind, line.cursor, z, {
          stroke,
          fill: line.attach === 'node' ? stroke : '#ffffff',
          large: line.attach !== 'free',
        }),
      );
    }
  }

  setSmartGuides(guides: readonly SnapGuide[]) {
    this.smartGuides = [...guides];
    this.drawSmartGuides();
    this.layers.overlays.batchDraw();
  }

  /** Shows the box-selection rectangle (page mm); null hides it. */
  setMarquee(rect: Rect | null) {
    if (!rect) this.marquee.visible(false);
    else {
      this.marquee.setAttrs({ visible: true, ...rect, fill: this.colors.selection, opacity: 1 });
      this.marquee.fillEnabled(true);
      this.marquee.setAttr('fill', hexAlpha(this.colors.selection, 0.1));
    }
    this.layers.overlays.batchDraw();
  }

  /** Screen <-> page conversions for tools. */
  toWorld(screen: Point): Point {
    return screenToWorld(this.view, screen);
  }

  private drawSmartGuides() {
    const group = this.smartGroup;
    group.destroyChildren();
    const z = this.view.zoom;
    const color = this.colors.smartGuide;
    for (const g of this.smartGuides) {
      const vertical = g.axis === 'x';
      group.add(
        new Konva.Line({
          points: vertical ? [g.value, g.start, g.value, g.end] : [g.start, g.value, g.end, g.value],
          stroke: color,
          strokeWidth: 1,
          strokeScaleEnabled: false,
        }),
      );
      if (g.gap && g.gap.size > 0.05) {
        const mid = (g.gap.from + g.gap.to) / 2;
        const text = this.options.formatLength?.(g.gap.size) ?? `${g.gap.size.toFixed(1)} mm`;
        const label = new Konva.Label({
          x: vertical ? g.value + 4 / z : mid,
          y: vertical ? mid : g.value + 4 / z,
          scaleX: 1 / z,
          scaleY: 1 / z,
        });
        label.add(new Konva.Tag({ fill: color, cornerRadius: 3 }));
        label.add(new Konva.Text({ text, fontSize: 10, padding: 3, fill: '#ffffff', fontStyle: '600' }));
        group.add(label);
      }
    }
  }

  private snapAnchor(next: Point): Point {
    const snap = this.options.snapPoint;
    const nodes = this.transformer.nodes();
    const anchor = this.transformer.getActiveAnchor();
    if (!snap || !anchor || anchor === 'rotater' || nodes.some((n) => Math.abs(n.rotation()) > 0.01))
      return next;
    const result = snap(screenToWorld(this.view, next), this.selectedIds);
    if (!result) {
      this.setSmartGuides([]);
      return next;
    }
    this.setSmartGuides(result.guides);
    return worldToScreen(this.view, result.point);
  }

  private finishTransform() {
    this.setSmartGuides([]);
    const changes: ElementTransform[] = [];
    for (const id of this.selectedIds) {
      const entry = this.nodeIndex.get(id);
      if (!entry) continue;
      const { node, element } = entry;
      const width = element.width * Math.abs(node.scaleX());
      const height = element.height * Math.abs(node.scaleY());
      changes.push({
        id,
        x: node.x() - width / 2,
        y: node.y() - height / 2,
        width,
        height,
        rotation: node.rotation(),
      });
    }
    const page = () => (this.pageId ? this.store.project.pages[this.pageId] : undefined);
    const before = page()?.elements;
    if (changes.length) this.options.onTransformEnd?.(changes);
    const after = page();
    if (!after) return;
    // A rejected command leaves the document as it was: rebuild the scaled nodes from it.
    if (after.elements === before) this.clearElements();
    this.drawElements(after);
    this.attachTransformer();
    this.stage.batchDraw();
  }

  /** Guides can be dragged only when interactive (not while panning with the hand tool). */
  setInteractive(interactive: boolean) {
    this.interactive = interactive;
    this.guideGroup.listening(interactive);
    this.guideGroup.getChildren().forEach((g) => g.draggable(interactive));
    this.transformer.listening(interactive);
  }

  /** Resize keeps proportions (Shift inverts it while dragging). */
  setKeepRatio(keep: boolean) {
    this.transformer.keepRatio(keep);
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
      this.backgroundGroup.destroyChildren();
      this.layers.panels.destroyChildren();
      this.layoutGroup.destroyChildren();
      this.overlayGroup.destroyChildren();
      this.guideGroup.destroyChildren();
      this.last = { project };
      this.stage.batchDraw();
      return;
    }

    if (settingsChanged || prev.page?.background !== page.background) this.drawBackground(project, page);
    if (settingsChanged || prev.page?.layout !== page.layout) {
      this.layoutPreview = null;
      this.drawPanels(project, page);
      this.drawLayoutOverlay();
    }
    if (
      prev.page?.elements !== page.elements ||
      prev.page?.layout.gutter !== page.layout.gutter ||
      prev.page?.background !== page.background
    ) {
      this.previewOrigin = null;
      this.drawElements(page);
      this.attachTransformer();
    }
    if (settingsChanged || prev.page?.guides !== page.guides || prev.project?.guides !== project.guides) {
      this.last = { ...this.last, project, page };
      this.drawOverlays(true);
    }
    this.last = { ...this.last, project, page };
    if (this.crop || this.dropTarget) this.drawImageOverlay();
    this.stage.batchDraw();
  }

  // ---------- layers ----------

  private drawBackground(project: Project, page: Page) {
    const layer = this.backgroundGroup;
    layer.destroyChildren();
    const b = bleedRect(project.settings);
    const bg = page.background;
    layer.add(
      new Konva.Rect({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        fill: bg.type === 'color' ? bg.color : '#ffffff',
        shadowColor: this.colors.shadow,
        shadowBlur: 24,
        shadowOffsetY: 6,
        shadowOpacity: 0.55,
        shadowForStrokeEnabled: false,
      }),
    );
    if (bg.type === 'image') {
      const images = this.images;
      layer.add(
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
  }

  private drawPanels(project: Project, page: Page) {
    const layer = this.layers.panels;
    layer.destroyChildren();
    const layout = this.layoutPreview ?? page.layout;
    for (const shape of computePanels(layout, project.settings)) {
      const panel = layout.panels.find((p) => p.id === shape.id);
      if (!panel) continue;
      const { outer, radius, inner, innerRadius } = panelOutlines(panel, shape.polygon);
      const { width, color, dash } = panel.border;
      const image = panel.fill.type === 'image' ? panel.fill.image : null;
      const frame = boundingBox(shape.polygon);
      const images = this.images;
      layer.add(
        new Konva.Shape({
          id: panel.id,
          name: 'panel',
          listening: false,
          fill: image ? undefined : fillColor(panel.fill),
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
        layer.add(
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
  }

  private clearElements() {
    for (const { node } of this.elementNodes.values()) node.destroy();
    this.elementNodes.clear();
    this.nodeIndex.clear();
  }

  private drawElements(page: Page) {
    this.hitStale = true;
    const look: ElementLook = {
      gutter: page.layout.gutter,
      paper: page.background.type === 'color' ? page.background.color : '#ffffff',
      images: this.images,
    };
    const lookKey = `${look.gutter}|${look.paper}`;
    const seen = new Set<ElementId>();
    const order: Record<'below' | 'above', Konva.Group[]> = { below: [], above: [] };
    for (const element of page.elements) {
      seen.add(element.id);
      let entry = this.elementNodes.get(element.id);
      if (!entry || entry.element !== element || entry.look !== lookKey) {
        entry?.node.destroy();
        entry = { element, node: buildElement(element, look), look: lookKey };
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
        if (node.getParent() !== layer) node.moveTo(layer);
        // The page sheet stays under everything in the "below" layer.
        node.zIndex(z === 'below' ? i + 1 : i);
      });
    }
    this.drawBridges(page);
    this.applyPanelClips(page);
    this.nodeIndex = new Map();
    for (const entry of this.elementNodes.values()) this.indexNode(entry.element, entry.node);
    this.applyIsolation();
    this.applyEditingText();
    this.drawHover();
    // Web fonts load on demand; redraw once the page's fonts are in.
    const fonts = fontsOf(page.elements);
    if (!fontsReady(fonts)) {
      void loadFonts(fonts).then(() => {
        if (this.pageId === page.id) this.redrawText();
      });
    }
  }

  /** Balloons and text in "clip" mode are cut by the outline of their panel. */
  private applyPanelClips(page: Page) {
    const layout = this.layoutPreview ?? page.layout;
    let panels: Map<string, Point[]> | null = null;
    for (const e of page.elements) {
      const node = this.elementNodes.get(e.id)?.node;
      if (!node) continue;
      const clipped =
        (e.type === 'balloon' || e.type === 'text') && e.containment === 'clip' && e.containerPanelId;
      if (!clipped) {
        if (node.clipFunc()) node.clipFunc(undefined as never);
        continue;
      }
      panels ??= new Map(
        computePanels(layout, this.store.project.settings).map((s) => [s.id, s.polygon] as const),
      );
      const polygon = panels.get(e.containerPanelId!);
      if (!polygon) {
        node.clipFunc(undefined as never);
        continue;
      }
      // The node draws in the element's unrotated frame.
      const local = polygon.map((p) => pageToShapeFrame(e, p));
      node.clipFunc((ctx) => {
        ctx.beginPath();
        local.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      });
    }
  }

  /** Draws each balloon link just above the higher of its two balloons. */
  private drawBridges(page: Page) {
    for (const b of this.bridges) b.destroy();
    this.bridges = [];
    const balloons = new Map<ElementId, BalloonElement>();
    for (const e of page.elements) if (e.type === 'balloon') balloons.set(e.id, e);
    for (const from of balloons.values()) {
      const to = from.link ? balloons.get(from.link.to) : undefined;
      if (!to || !from.visible || !to.visible) continue;
      const a = this.elementNodes.get(from.id)?.node;
      const b = this.elementNodes.get(to.id)?.node;
      if (!a || !b) continue;
      const above = (n: Konva.Group) => (n.getParent() === this.layers.above ? 1 : 0);
      const top = above(a) !== above(b) ? (above(a) ? a : b) : a.zIndex() > b.zIndex() ? a : b;
      const bridge = new Konva.Shape({
        name: 'balloon-bridge',
        listening: false,
        opacity: Math.min(from.opacity, to.opacity),
        sceneFunc(ctx) {
          drawBalloonBridge(nativeContext(ctx as unknown as { _context: unknown }), from, to);
        },
      });
      top.getParent()!.add(bridge);
      bridge.zIndex(top.zIndex() + 1);
      this.bridges.push(bridge);
    }
  }

  private indexNode(element: Element, node: Konva.Group) {
    this.nodeIndex.set(element.id, { element, node });
    if (element.type !== 'group') return;
    for (const child of element.children) {
      const childNode = node.findOne<Konva.Group>(`#${child.id}`);
      if (childNode) this.indexNode(child, childNode);
    }
  }

  /** Outlines an element (layers panel hover); null clears it. */
  setHover(id: ElementId | null) {
    this.hoverId = id;
    this.drawHover();
    this.layers.overlays.batchDraw();
  }

  private drawHover() {
    const node = this.hoverId ? this.nodeIndex.get(this.hoverId)?.node : undefined;
    const layer = node?.getLayer();
    if (!node || !layer || !node.isVisible()) {
      this.hoverRect.visible(false);
      return;
    }
    const r = node.getClientRect({ relativeTo: layer, skipStroke: true });
    this.hoverRect.setAttrs({ ...r, visible: true, stroke: this.colors.selection });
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

    if (o.readingOrder && this.readingBadges) {
      const badge = (at: { x: number; y: number }, label: string, big: boolean) => {
        const r = px(big ? 11 : 8);
        const g = new Konva.Group({ x: at.x, y: at.y, listening: false, name: 'reading-badge' });
        g.add(
          new Konva.Circle({
            radius: r,
            fill: big ? this.colors.selection : '#ffffff',
            stroke: this.colors.selection,
            strokeWidth: 1.5,
            strokeScaleEnabled: false,
          }),
          new Konva.Text({
            text: label,
            x: -r,
            y: -r,
            width: r * 2,
            height: r * 2,
            align: 'center',
            verticalAlign: 'middle',
            fontSize: px(big ? 12 : 10),
            fontStyle: 'bold',
            fontFamily: 'Inter Variable, sans-serif',
            fill: big ? '#ffffff' : this.colors.selection,
          }),
        );
        group.add(g);
      };
      for (const b of this.readingBadges.panels) badge(b.at, b.label, true);
      for (const b of this.readingBadges.lettering) badge(b.at, b.label, false);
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

function nodeGlyph(
  kind: 'free' | 'edge' | 'border',
  p: Point,
  zoom: number,
  style: { stroke: string; fill: string; large: boolean },
): Konva.Shape {
  const r = (style.large ? 6 : 4.5) / zoom;
  const common = { fill: style.fill, stroke: style.stroke, strokeWidth: 1.5, strokeScaleEnabled: false };
  if (kind === 'border') return new Konva.Circle({ ...common, x: p.x, y: p.y, radius: r });
  if (kind === 'edge') {
    return new Konva.RegularPolygon({ ...common, x: p.x, y: p.y, sides: 4, radius: r * 1.3 });
  }
  return new Konva.Rect({ ...common, x: p.x - r, y: p.y - r, width: r * 2, height: r * 2 });
}

/** Adds alpha to a #rrggbb color; other formats are returned unchanged. */
function hexAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
