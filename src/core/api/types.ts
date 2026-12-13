import type { z } from 'zod';
import type { CommandSource, DocumentStore, Transaction } from '../commands';
import type { ExportScope } from '../export';
import type {
  AssetId,
  AssetRef,
  EdgeId,
  ElementId,
  ExportSettings,
  PageId,
  PanelId,
  Project,
} from '../model';

/** An image's stored bytes, described; the document only keeps this. */
export type StoredImage = Pick<
  AssetRef,
  'hash' | 'name' | 'mime' | 'bytes' | 'width' | 'height' | 'hasAlpha'
>;

export interface ProjectListing {
  id: string;
  name: string;
  pages: number;
  chapters: number;
  updatedAt: string;
}

export interface ApiSelection {
  pageId: PageId | null;
  panelIds: PanelId[];
  dividerIds: EdgeId[];
  elementIds: ElementId[];
}

export interface RenderedPage {
  dataUrl: string;
  mime: string;
  width: number;
  height: number;
}

export interface ExportedFile {
  path: string;
  mime: string;
  bytes: number;
  /** The file itself, when it was asked for instead of a download. */
  dataUrl?: string;
}

/**
 * What the place running the API provides. The browser app has everything;
 * the CLI and the MCP server's file mode have no canvas, so they leave out
 * rendering, and calls that need it fail with a clear error.
 */
export interface ApiHost {
  /** The open document, or null when no project is open. */
  store(): DocumentStore | null;
  /** Who the changes are recorded as in the history. */
  source: CommandSource;
  /** Waits until lettering can be measured with its real fonts, so that balloons fit their text. */
  fontsReady?(): Promise<void>;
  /** Reads an image (data URL, web address or, in Node, a file path) and stores its bytes. */
  storeImage?(source: string, name?: string): Promise<StoredImage>;
  selection?(): ApiSelection;
  listProjects?(): Promise<ProjectListing[]>;
  /** Saves a new project; `open` also switches to it. */
  addProject?(project: Project, open: boolean): Promise<void>;
  openProject?(id: string): Promise<void>;
  renderPage?(
    pageId: PageId,
    options: { dpi: number; includeBleed: boolean; format: 'png' | 'jpeg' },
  ): Promise<RenderedPage>;
  exportPages?(
    scope: ExportScope,
    settings: ExportSettings,
    destination: 'download' | 'data',
  ): Promise<ExportedFile[]>;
}

export interface QueryContext {
  host: ApiHost;
  store: DocumentStore;
  project: Project;
}

export interface ActionContext {
  tx: Transaction;
  /** The working copy, with the changes made so far. */
  readonly project: Project;
  /** The library id of an image given as an asset id or a source (which is added to the library). */
  image(source: string, name?: string): AssetId;
}

interface MethodBase<S extends z.ZodType> {
  /** One or two plain sentences: what it does and what to watch for. */
  summary: string;
  /** What the result holds, in words. */
  returns: string;
  input: S;
}

/** Reads the document; changes nothing. */
export interface QueryMethod<S extends z.ZodType, R> extends MethodBase<S> {
  kind: 'query';
  run(ctx: QueryContext, input: z.output<S>): R | Promise<R>;
}

/** Changes the document as one undo step. Runs inside a transaction, so it must be synchronous. */
export interface ActionMethod<S extends z.ZodType, R, E extends object = object> extends MethodBase<S> {
  kind: 'action';
  /** The undo step's name. */
  label: string | ((input: z.output<S>) => string);
  /** Where the input holds images, loaded before the action runs: field names, or paths with * for "each". */
  images?: readonly string[];
  run(ctx: ActionContext, input: z.output<S>): R;
  /** Adds what only shows once the change is complete (such as positions after balloons settle in their panel). */
  report?(project: Project, result: NoInfer<R>): E;
}

/** Works on the app around the document: projects, undo, rendering, exporting. */
export interface AppMethod<S extends z.ZodType, R> extends MethodBase<S> {
  kind: 'app';
  run(ctx: { host: ApiHost; store: DocumentStore | null }, input: z.output<S>): Promise<R> | R;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyMethod = QueryMethod<any, any> | ActionMethod<any, any, any> | AppMethod<any, any>;

export const query = <S extends z.ZodType, R>(def: Omit<QueryMethod<S, R>, 'kind'>): QueryMethod<S, R> => ({
  kind: 'query',
  ...def,
});
export const action = <S extends z.ZodType, R, E extends object = object>(
  def: Omit<ActionMethod<S, R, E>, 'kind'>,
): ActionMethod<S, R, E> => ({ kind: 'action', ...def });
export const appMethod = <S extends z.ZodType, R>(def: Omit<AppMethod<S, R>, 'kind'>): AppMethod<S, R> => ({
  kind: 'app',
  ...def,
});
