import type { CommandDefinition } from '@core/commands';
import type { ElementId, PageId, Point, Project } from '@core/model';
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
  setSelection(ids: readonly ElementId[]): void;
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
  /** Abandons the current gesture (Escape, lost capture, page change). Returns true if one was active. */
  cancel(ctx: ToolContext): boolean;
  /** Whether a gesture is in progress. */
  readonly busy: boolean;
}
