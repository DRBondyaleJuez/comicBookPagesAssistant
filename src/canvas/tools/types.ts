import type { CommandDefinition } from '@core/commands';
import type {
  BalloonElement,
  BalloonKind,
  EdgeId,
  ElementId,
  ImageFill,
  NodeId,
  PageId,
  PanelId,
  Point,
  Project,
  Rect,
  ShapeKind,
  TextElement,
} from '@core/model';
import type { RadialHandle } from './gradientHandle';
import type { CropView } from '../cropHandles';
import type { Renderer } from '../renderer';
import type { SnapSettings } from './snapping';

/** A pointer event as tools see it: screen px within the stage and page mm. */
export interface ToolPointer {
  pointerId: number;
  screen: Point;
  world: Point;
  button: number;
  pointerType: string;
  shift: boolean;
  alt: boolean;
  /** Ctrl or Cmd. */
  mod: boolean;
}

export interface LayoutSelection {
  panels: readonly PanelId[];
  edges: readonly EdgeId[];
}

/** What tools may read and do. The UI provides it; tools never touch Svelte state directly. */
export interface ToolContext {
  readonly renderer: Renderer;
  readonly project: Project;
  readonly pageId: PageId | null;
  /** Screen px per mm. */
  readonly zoom: number;
  readonly selection: readonly ElementId[];
  /** The group being edited: its children are what clicks select. Null for the top level. */
  readonly container: ElementId | null;
  readonly snap: SnapSettings;
  /** Grid spacing in mm when the grid is shown, otherwise null. */
  readonly gridSpacing: number | null;
  readonly guidesVisible: boolean;
  /** The live area of the current page settings (where panels live). */
  readonly live: Rect;
  /** Selected panels and dividers (exclusive with the element selection). */
  readonly layoutSelection: LayoutSelection;
  /** Split tool orientation: vertical cuts when true (Tab toggles). */
  readonly splitVertical: boolean;
  /** Node handles that can be grabbed: every node, or only these. */
  readonly visibleNodes: 'all' | readonly NodeId[];
  /** What the shape tool draws. */
  readonly shapeKind: ShapeKind;
  /** What the balloon tool adds. */
  readonly balloonKind: BalloonKind;
  /** The polygon or path whose points are being edited, if any. */
  readonly editingShapeId: ElementId | null;
  setEditingShape(id: ElementId | null): void;
  /** The radial gradient being edited in the fill picker, whose handles can be dragged. */
  readonly gradientHandle: RadialHandle | null;
  /** The image being reframed in crop mode, if any. */
  readonly crop: CropView | null;
  /** Previews a new framing for the image in crop mode. */
  setCropFill(fill: ImageFill): void;
  /** Ends crop mode, keeping the framing as one undo step. */
  finishCrop(): void;
  setSelection(ids: readonly ElementId[]): void;
  /**
   * Opens the in-place text editor on a text or balloon. New texts are added
   * when typing ends; `created` marks a balloon just added, removed again if
   * it is left empty.
   */
  editText(element: TextElement | BalloonElement, isNew: boolean, options?: { created?: boolean }): void;
  setLayoutSelection(selection: Partial<LayoutSelection>): void;
  /** Panel or divider under the pointer, for hover outlines. */
  setLayoutHover(hover: { panel?: PanelId | null; edge?: EdgeId | null; node?: NodeId | null }): void;
  /** Marks a node whose drag the layout refuses (null clears it). */
  setInvalidNode(id: NodeId | null): void;
  /** A short message about the gesture in progress; null hides it. */
  setHint(text: string | null): void;
  panBy(dx: number, dy: number): void;
  /** Runs a command through the UI's document store (rejections become toasts). */
  run<P, R>(def: CommandDefinition<string, P, R>, payload: NoInfer<P>): R | undefined;
}

export interface Tool {
  readonly id: string;
  /** CSS cursor while the tool is idle. */
  readonly cursor: string;
  down(ctx: ToolContext, p: ToolPointer): void;
  move(ctx: ToolContext, p: ToolPointer): void;
  up(ctx: ToolContext, p: ToolPointer): void;
  /** Pointer moves with no gesture in progress; returns the cursor to show (null for the default). */
  hover?(ctx: ToolContext, p: ToolPointer): string | null;
  /** Keys while the tool is active (Enter, Backspace...). Return true when handled. */
  key?(ctx: ToolContext, key: string): boolean;
  /** The pointer left the canvas or the tool was switched away. */
  leave?(ctx: ToolContext): void;
  /** Abandons the current gesture (Escape, lost capture, page change). Returns true if one was active. */
  cancel(ctx: ToolContext): boolean;
  /** Whether a gesture is in progress. */
  readonly busy: boolean;
}
