import type { PageChange } from '@core/bridge';
import type { CbpmContents } from '@services/files';
import { getContext, setContext } from 'svelte';
import type { FillTarget } from '@core/commands';
import type { CropView } from '@canvas/cropHandles';
import type { OverlayOptions } from '@canvas/renderer';
import { DEFAULT_SNAP, type SnapSettings } from '@canvas/tools';
import { clampZoom, constrainPan, fitRect, fitWidth, zoomAt, type Size, type View } from '@canvas/viewport';
import type {
  Adjustment,
  BalloonElement,
  ChapterId,
  EdgeId,
  Element,
  ElementId,
  ImageFill,
  ImageTarget,
  NodeId,
  PageId,
  PanelId,
  Point,
  Rect,
  ShapeKind,
  BalloonKind,
  TextElement,
} from '@core/model';
import { selectRange } from '../lib/sorter';

/** Crop mode: the image being reframed, on which page, and its framing before. */
/** Where a dropped image goes: into a frame, or onto the page as a floating image. */
export type DropTarget = ImageTarget | { kind: 'float' };

export interface CropSession extends CropView {
  pageId: PageId;
  original: ImageFill;
}

/** Text being edited in place: an existing text or balloon, or a new text not added yet. */
export interface TextEditSession {
  pageId: PageId;
  element: TextElement | BalloonElement;
  isNew: boolean;
  /** A balloon the balloon tool just added: it is removed again if left empty. */
  created?: boolean;
}

export type ToolId = 'select' | 'hand' | 'split' | 'line' | 'shape' | 'text' | 'balloon' | 'sfx';
export type InspectorTab = 'design' | 'page' | 'layers' | 'history';

export type Overlays = OverlayOptions;
export type GuideScope = 'page' | 'project';
export type ZoomMode = 'fit' | 'fitWidth' | 'manual';

const DEFAULT_OVERLAYS: Overlays = {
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

/** Screen px kept around the page when fitting. */
export const FIT_MARGIN = 40;

const LAYOUT_KEY = 'cbpm.editor.layout';

interface PersistedLayout {
  leftWidth: number;
  rightWidth: number;
  overlays: Overlays;
  sorterView: SorterView;
  storyboardCard: number;
  rulers: boolean;
  guideScope: GuideScope;
  snap: SnapSettings;
  lockRatio: boolean;
  showNodes: boolean;
  spread: boolean;
  onionSkin: OnionSkin;
}

/** Which neighbouring page shows faintly over the current one. */
export type OnionSkin = 'off' | 'previous' | 'next';

/** Elements copied with Ctrl+C / Ctrl+X. */
export interface ElementClipboard {
  elements: Element[];
  sourcePageId: PageId;
  /** How many times it was pasted on its own page (each paste is offset further). */
  pastes: number;
}

export type EditorView = 'canvas' | 'storyboard';

export type AlignTarget = 'selection' | 'page' | 'live' | 'key';

export type SorterView = 'list' | 'grid';

function loadLayout(): PersistedLayout {
  const fallback: PersistedLayout = {
    leftWidth: 240,
    rightWidth: 288,
    overlays: DEFAULT_OVERLAYS,
    sorterView: 'list',
    storyboardCard: 180,
    rulers: true,
    guideScope: 'page',
    snap: DEFAULT_SNAP,
    lockRatio: false,
    showNodes: false,
    spread: false,
    onionSkin: 'off',
  };
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as Partial<PersistedLayout>;
    return {
      ...fallback,
      ...saved,
      overlays: { ...DEFAULT_OVERLAYS, ...saved.overlays },
      snap: { ...DEFAULT_SNAP, ...saved.snap },
    };
  } catch {
    return fallback;
  }
}

/** UI state that is not part of the document (not undoable, not saved in projects). */
export class EditorState {
  tool = $state<ToolId>('select');
  inspectorTab = $state<InspectorTab>('page');
  currentPageId = $state<PageId | null>(null);
  /** Pages selected in the sorter. Always contains the current page when non-empty. */
  selectedPageIds = $state<PageId[]>([]);
  /** Where a Shift-click range starts. */
  selectionAnchor = $state<PageId | null>(null);
  sorterView = $state<SorterView>('list');
  view = $state<EditorView>('canvas');
  /** Storyboard card width in CSS px. */
  storyboardCard = $state(180);
  /** Screen pixels per mm. */
  zoom = $state(1);
  /** Screen position of the world origin (the trim's top-left corner). */
  panX = $state(0);
  panY = $state(0);
  /** In "fit" modes the view is recomputed when the canvas or page size changes. */
  zoomMode = $state<ZoomMode>('fit');
  /** Size of the canvas in screen px, set by the canvas. */
  viewportSize = $state.raw<Size>({ width: 0, height: 0 });
  /** What fitting frames: the page including bleed, set by the canvas. */
  contentRect = $state.raw<Rect>({ x: 0, y: 0, width: 1, height: 1 });
  rulers = $state(true);
  guideScope = $state<GuideScope>('page');
  /** Pointer position over the page in mm, or null when outside the canvas. */
  cursor = $state<Point | null>(null);
  /** Selected top-level elements on the current page, in selection order. */
  selectedElementIds = $state<ElementId[]>([]);
  snap = $state<SnapSettings>({ ...DEFAULT_SNAP });
  /** Keep width/height proportional when resizing (Shift inverts it while dragging). */
  lockRatio = $state(false);
  clipboard = $state.raw<ElementClipboard | null>(null);
  /** Element outlined on the canvas while hovering its row in the layers panel. */
  hoveredElementId = $state<ElementId | null>(null);
  /** Groups expanded in the layers panel. */
  expandedGroups = $state<ElementId[]>([]);
  /** The group being edited (double-click to enter, Esc to leave); its children are selectable on canvas. */
  isolatedGroupId = $state<ElementId | null>(null);
  /** What the align buttons line elements up with. */
  alignTo = $state<AlignTarget>('selection');
  /** Selected panels and dividers on the current page (never together with elements). */
  selectedPanelIds = $state<PanelId[]>([]);
  selectedEdgeIds = $state<EdgeId[]>([]);
  /** Panel or divider under the pointer, outlined on the canvas. */
  hoveredPanelId = $state<PanelId | null>(null);
  hoveredEdgeId = $state<EdgeId | null>(null);
  /** The background being edited in the fill picker, for its handles on the page. */
  fillTarget = $state.raw<{ pageId: PageId; target: FillTarget } | null>(null);
  /** The split tool cuts vertically when true (Tab toggles). */
  splitVertical = $state(false);
  /** Show every layout node's handle (N); otherwise only the selected dividers' nodes. */
  showNodes = $state(false);
  /** Show the facing page beside the current one. */
  spread = $state(false);
  onionSkin = $state<OnionSkin>('off');
  /** The chapter overview over the canvas. */
  overviewOpen = $state(false);
  /** The full-screen reader (F5). */
  readerOpen = $state(false);
  /** The layout template drawer beside the canvas. */
  templatesOpen = $state(false);
  /** The asset library drawer beside the canvas (shares the spot with the templates). */
  assetsOpen = $state(false);
  /** Bumped to open the "Save version" form in the history tab. */
  saveVersionRequest = $state(0);
  /** The comic effects gallery drawer (shares the spot with the templates and assets). */
  fxOpen = $state(false);
  /** The find and replace dialog (Ctrl+F). */
  findOpen = $state(false);
  /** The script import dialog. */
  scriptOpen = $state(false);
  /** The page spec dialog. */
  specOpen = $state(false);
  /** The Export dialog. */
  exportOpen = $state(false);
  /** Open the Export dialog on its .cbpm tab (File > Save a copy). */
  exportNative = $state(false);
  /** Open the Export dialog on this chapter (Export chapter…). */
  exportChapterId = $state<ChapterId | null>(null);
  /** The weight dashboard drawer (status bar size chip). */
  weightOpen = $state(false);
  /** The automation console under the canvas (Ctrl+`). */
  consoleOpen = $state(false);
  /** What an AI agent just changed, outlined on the canvas for a moment. */
  agentFlash = $state.raw<{ key: number; changes: PageChange[] } | null>(null);
  /** The command palette (Ctrl+K). */
  paletteOpen = $state(false);
  /** Bumped to show or hide the pointer moved with the arrow keys (C). */
  keyboardPointerRequest = $state(0);
  /** The keyboard shortcut cheat sheet (?). */
  shortcutsOpen = $state(false);
  /** The project settings dialog. */
  settingsOpen = $state(false);
  /** A .cbpm file opened for "Import pages from a file", waiting in the import dialog. */
  importFile = $state.raw<CbpmContents | null>(null);
  /** What the shape tool draws. */
  shapeKind = $state<ShapeKind>('rect');
  /** What the balloon tool adds. */
  balloonKind = $state<BalloonKind>('speech');
  /** Polygon or path in point-editing mode. */
  editingShapeId = $state<ElementId | null>(null);
  /** An image fill being reframed (crop mode). Replaced, never mutated. */
  crop = $state.raw<CropSession | null>(null);
  /** The image open in the image editor (filters, color to transparent). */
  imageEdit = $state.raw<{ pageId: PageId; target: ImageTarget } | null>(null);
  /** Text being typed on the canvas. Replaced, never mutated. */
  textEdit = $state.raw<TextEditSession | null>(null);
  /** An adjustment stack copied with "Copy adjustments". */
  adjustmentClipboard = $state.raw<Adjustment[] | null>(null);
  /** Where a dragged image would land, for the drop hint. */
  dropTarget = $state.raw<DropTarget | null>(null);
  hoveredNodeId = $state<NodeId | null>(null);
  /** A node being dragged somewhere the layout refuses. */
  invalidNodeId = $state<NodeId | null>(null);
  /** A short message about the current canvas gesture (e.g. why a drag is refused). */
  canvasHint = $state<string | null>(null);

  leftWidth = $state(240);
  rightWidth = $state(288);
  overlays = $state<Overlays>({ ...DEFAULT_OVERLAYS });

  constructor() {
    const layout = loadLayout();
    this.leftWidth = layout.leftWidth;
    this.rightWidth = layout.rightWidth;
    this.overlays = layout.overlays;
    this.sorterView = layout.sorterView;
    this.storyboardCard = layout.storyboardCard;
    this.rulers = layout.rulers;
    this.guideScope = layout.guideScope;
    this.snap = layout.snap;
    this.lockRatio = layout.lockRatio;
    this.showNodes = layout.showNodes;
    this.spread = layout.spread;
    this.onionSkin = layout.onionSkin;
  }

  toggleNodes() {
    this.showNodes = !this.showNodes;
    this.persistLayout();
  }

  selectElements(ids: readonly ElementId[]) {
    const unique = ids.filter((id, i) => ids.indexOf(id) === i);
    const same =
      unique.length === this.selectedElementIds.length &&
      unique.every((id, i) => id === this.selectedElementIds[i]);
    if (!same) this.selectedElementIds = unique;
    if (unique.length) this.selectLayout({ panels: [], edges: [] });
    // Point editing ends when its shape is no longer the selection.
    if (this.editingShapeId && !(unique.length === 1 && unique[0] === this.editingShapeId)) {
      this.editingShapeId = null;
    }
  }

  /** Selects panels and/or dividers; selecting any clears the element selection. */
  selectLayout(selection: { panels?: readonly PanelId[]; edges?: readonly EdgeId[] }) {
    const unique = <T>(list: readonly T[]) => list.filter((x, i) => list.indexOf(x) === i);
    const panels = selection.panels ? unique(selection.panels) : this.selectedPanelIds;
    const edges = selection.edges ? unique(selection.edges) : this.selectedEdgeIds;
    const same = (a: readonly string[], b: readonly string[]) =>
      a.length === b.length && a.every((x, i) => x === b[i]);
    if (!same(panels, this.selectedPanelIds)) this.selectedPanelIds = panels;
    if (!same(edges, this.selectedEdgeIds)) this.selectedEdgeIds = edges;
    if ((panels.length || edges.length) && this.selectedElementIds.length) this.selectedElementIds = [];
  }

  get hasLayoutSelection() {
    return this.selectedPanelIds.length > 0 || this.selectedEdgeIds.length > 0;
  }

  /** The current world-to-screen transform. */
  get viewTransform(): View {
    return { zoom: this.zoom, x: this.panX, y: this.panY };
  }

  /** Sets the view; a manual change leaves the fit modes. */
  setView(view: View, manual = true) {
    const zoom = clampZoom(view.zoom, MIN_ZOOM, MAX_ZOOM);
    const size = this.viewportSize;
    const next =
      size.width > 0 && size.height > 0
        ? constrainPan({ ...view, zoom }, this.contentRect, size)
        : { ...view, zoom };
    this.zoom = next.zoom;
    this.panX = next.x;
    this.panY = next.y;
    if (manual) this.zoomMode = 'manual';
  }

  private get center(): Point {
    return { x: this.viewportSize.width / 2, y: this.viewportSize.height / 2 };
  }

  /** Zooms to `zoom` (px per mm), keeping `anchor` (screen px, default: canvas center) in place. */
  zoomTo(zoom: number, anchor: Point = this.center) {
    this.setView(zoomAt(this.viewTransform, anchor, clampZoom(zoom, MIN_ZOOM, MAX_ZOOM)));
  }

  zoomBy(factor: number, anchor?: Point) {
    this.zoomTo(this.zoom * factor, anchor);
  }

  setZoom(value: number) {
    this.zoomTo(value);
  }

  /** 1 = 100 % (physical size on a 96 dpi screen). */
  zoomToPercent(fraction: number) {
    this.zoomTo(PX_PER_MM_AT_100 * fraction);
  }

  panBy(dx: number, dy: number) {
    this.setView({ zoom: this.zoom, x: this.panX + dx, y: this.panY + dy });
  }

  fit() {
    this.zoomMode = 'fit';
    this.applyFit();
  }

  fitToWidth() {
    this.zoomMode = 'fitWidth';
    this.applyFit();
  }

  /** Recomputes the view in the fit modes; call after the canvas or page size changes. */
  applyFit() {
    const size = this.viewportSize;
    if (size.width <= 0 || size.height <= 0 || this.zoomMode === 'manual') return;
    const view =
      this.zoomMode === 'fit'
        ? fitRect(this.contentRect, size, FIT_MARGIN)
        : fitWidth(this.contentRect, size, FIT_MARGIN);
    this.setView(view, false);
  }

  /** Click selection shared by the sorter and the storyboard: plain, Ctrl/Cmd (toggle) or Shift (range). */
  clickPage(id: PageId, mods: { shift: boolean; toggle: boolean }, readingOrder: readonly PageId[]) {
    if (mods.shift && this.selectionAnchor) {
      this.selectedPageIds = selectRange(readingOrder, this.selectionAnchor, id);
      this.currentPageId = id;
    } else if (mods.toggle) {
      const selected = this.selectedPageIds.includes(id);
      if (selected && this.selectedPageIds.length > 1) {
        this.selectedPageIds = this.selectedPageIds.filter((p) => p !== id);
        if (this.currentPageId === id) this.currentPageId = this.selectedPageIds.at(-1) ?? id;
      } else if (!selected) {
        this.selectedPageIds = [...this.selectedPageIds, id];
        this.currentPageId = id;
      }
      this.selectionAnchor = id;
    } else {
      this.openPage(id);
    }
  }

  /** Make a page current and the only selected one. */
  openPage(id: PageId) {
    this.currentPageId = id;
    this.selectedPageIds = [id];
    this.selectionAnchor = id;
  }

  persistLayout() {
    const data: PersistedLayout = {
      leftWidth: this.leftWidth,
      rightWidth: this.rightWidth,
      overlays: $state.snapshot(this.overlays),
      sorterView: this.sorterView,
      storyboardCard: this.storyboardCard,
      rulers: this.rulers,
      guideScope: this.guideScope,
      snap: $state.snapshot(this.snap),
      lockRatio: this.lockRatio,
      showNodes: this.showNodes,
      spread: this.spread,
      onionSkin: this.onionSkin,
    };
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(data));
  }
}

/** CSS pixels per mm at 100 % ("physical size" on a standard 96 dpi screen). */
export const PX_PER_MM_AT_100 = 96 / 25.4;
export const MIN_ZOOM = PX_PER_MM_AT_100 * 0.05;
export const MAX_ZOOM = PX_PER_MM_AT_100 * 8;

const KEY = Symbol('editor');

export function setEditorContext(state: EditorState): EditorState {
  return setContext(KEY, state);
}

export function getEditorContext(): EditorState {
  const state = getContext<EditorState | undefined>(KEY);
  if (!state) throw new Error('getEditorContext() called outside an editor');
  return state;
}
