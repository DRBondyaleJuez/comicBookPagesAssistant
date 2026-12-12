import { getContext, setContext } from 'svelte';
import type { Page, PageId, ProjectSettings } from '@core/model';
import { PageRenderer, ThumbnailService } from '@services/export';
import type { DocumentState } from './document.svelte';

const KEY = Symbol('thumbnails');

/**
 * Raster thumbnails of the open project's pages for Svelte: a page's image
 * once rendered, updated after edits. Pages that are not the document's own
 * (previews with other settings) get none and keep their SVG thumbnail.
 */
export class ThumbnailState {
  /** Bumped when any thumbnail changes, so readers re-run. */
  private version = $state(0);
  private readonly service: ThumbnailService;
  private readonly renderer: PageRenderer;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly doc: DocumentState,
    resolveUrl: (hash: string) => Promise<string | undefined>,
  ) {
    // Thumbnails are small: images need not be decoded at full size, nor kept for long.
    this.renderer = new PageRenderer({ resolveUrl, maxImageSize: 640, maxImageBytes: 96 * 1024 * 1024 });
    this.service = new ThumbnailService(this.renderer, () => this.doc.project);
    this.unsubscribe = this.service.subscribe(() => this.version++);
  }

  private owns(page: Page, settings: ProjectSettings): boolean {
    return this.doc.project.pages[page.id] === page && this.doc.project.settings === settings;
  }

  /** The page's raster thumbnail URL, or null (use the SVG one). */
  url(page: Page, settings: ProjectSettings): string | null {
    void this.version;
    if (this.doc.project.settings !== settings || !this.doc.project.pages[page.id]) return null;
    return this.service.url(page.id as PageId);
  }

  /** Asks for a fresh thumbnail of the page if it changed. */
  request(page: Page, settings: ProjectSettings) {
    if (this.owns(page, settings)) this.service.request(page.id as PageId);
  }

  stats() {
    return this.service.stats();
  }

  dispose() {
    this.unsubscribe();
    this.service.dispose();
    this.renderer.dispose();
  }
}

export function setThumbnailContext(state: ThumbnailState): ThumbnailState {
  return setContext(KEY, state);
}

/** The editor's thumbnails, or undefined outside the editor (home screen). */
export function getThumbnailContext(): ThumbnailState | undefined {
  return getContext<ThumbnailState | undefined>(KEY);
}
