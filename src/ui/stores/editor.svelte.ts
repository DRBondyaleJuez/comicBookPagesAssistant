import { getContext, setContext } from 'svelte';
import type { PageId, Point } from '@core/model';

export type ToolId = 'select' | 'hand' | 'split' | 'line' | 'shape' | 'text' | 'balloon';
export type InspectorTab = 'design' | 'page' | 'layers';

export interface Overlays {
  bleed: boolean;
  liveArea: boolean;
  grid: boolean;
}

const LAYOUT_KEY = 'cbpm.editor.layout';

interface PersistedLayout {
  leftWidth: number;
  rightWidth: number;
  overlays: Overlays;
  sorterView: SorterView;
}

export type SorterView = 'list' | 'grid';

function loadLayout(): PersistedLayout {
  const fallback: PersistedLayout = {
    leftWidth: 240,
    rightWidth: 288,
    overlays: { bleed: true, liveArea: true, grid: false },
    sorterView: 'list',
  };
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<PersistedLayout>) } : fallback;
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
  /** Screen pixels per mm. Set by the canvas; 'fit' is recomputed on resize. */
  zoom = $state(1);
  fitZoom = $state(1);
  zoomMode = $state<'fit' | 'manual'>('fit');
  /** Pointer position over the page in mm, or null when outside the canvas. */
  cursor = $state<Point | null>(null);

  leftWidth = $state(240);
  rightWidth = $state(288);
  overlays = $state<Overlays>({ bleed: true, liveArea: true, grid: false });

  constructor() {
    const layout = loadLayout();
    this.leftWidth = layout.leftWidth;
    this.rightWidth = layout.rightWidth;
    this.overlays = layout.overlays;
    this.sorterView = layout.sorterView;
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
    };
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(data));
  }

  setZoom(value: number) {
    this.zoomMode = 'manual';
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  }

  zoomBy(factor: number) {
    this.setZoom(this.zoom * factor);
  }

  fit() {
    this.zoomMode = 'fit';
    this.zoom = this.fitZoom;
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
