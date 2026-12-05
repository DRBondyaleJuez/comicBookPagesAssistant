import { getContext, setContext } from 'svelte';
import type { PageId, Point } from '@core/model';
import { selectRange } from '../lib/sorter';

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
  storyboardCard: number;
}

export type EditorView = 'canvas' | 'storyboard';

export type SorterView = 'list' | 'grid';

function loadLayout(): PersistedLayout {
  const fallback: PersistedLayout = {
    leftWidth: 240,
    rightWidth: 288,
    overlays: { bleed: true, liveArea: true, grid: false },
    sorterView: 'list',
    storyboardCard: 180,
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
  view = $state<EditorView>('canvas');
  /** Storyboard card width in CSS px. */
  storyboardCard = $state(180);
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
    this.storyboardCard = layout.storyboardCard;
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
