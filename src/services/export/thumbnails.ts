/**
 * Raster page thumbnails from the export renderer: real images, adjustments,
 * SFX and blend modes, at a small size. Pages are re-rendered lazily: a page
 * that changed is queued, and the queue runs one page at a time when the
 * browser is idle, a moment after the last change. Until then the previous
 * thumbnail stays up.
 */
import { MM_PER_INCH, type Page, type PageId, type Project } from '@core/model';
import type { PageRenderer } from './render';

interface Entry {
  page: Page;
  settings: Project['settings'];
  assets: Project['assets'];
  url: string;
}

export interface ThumbnailOptions {
  /** Thumbnail width in px (default 320). */
  width?: number;
  /** Wait after the last request before rendering (ms, default 400). */
  debounce?: number;
  /** Creates and revokes object URLs (swappable in tests). */
  urls?: { create(blob: Blob): string; revoke(url: string): void };
}

const idle = (fn: () => void) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 16);

export class ThumbnailService {
  private entries = new Map<PageId, Entry>();
  private queue = new Set<PageId>();
  private listeners = new Set<(pageId: PageId) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private disposed = false;
  private readonly width: number;
  private readonly debounce: number;
  private readonly urls: NonNullable<ThumbnailOptions['urls']>;

  constructor(
    private readonly renderer: PageRenderer,
    private readonly project: () => Project,
    options: ThumbnailOptions = {},
  ) {
    this.width = options.width ?? 320;
    this.debounce = options.debounce ?? 400;
    this.urls = options.urls ?? {
      create: (b) => URL.createObjectURL(b),
      revoke: (u) => URL.revokeObjectURL(u),
    };
  }

  /** How many pages have a thumbnail and how many wait, for the ?perf overlay. */
  stats(): { pages: number; queued: number } {
    return { pages: this.entries.size, queued: this.queue.size };
  }

  /** The page's latest thumbnail URL (possibly of an earlier version), or null. */
  url(pageId: PageId): string | null {
    return this.entries.get(pageId)?.url ?? null;
  }

  /** Whether the thumbnail shows the page as it is now. */
  fresh(pageId: PageId): boolean {
    const project = this.project();
    const e = this.entries.get(pageId);
    return (
      !!e &&
      e.page === project.pages[pageId] &&
      e.settings === project.settings &&
      e.assets === project.assets
    );
  }

  /** Queues the page if its thumbnail is missing or out of date. */
  request(pageId: PageId) {
    if (this.disposed || this.fresh(pageId)) return;
    this.queue.add(pageId);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.run();
    }, this.debounce);
  }

  /** Called with the page id whenever a thumbnail is updated. */
  subscribe(listener: (pageId: PageId) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private run() {
    if (this.running || this.disposed) return;
    const next = this.queue.values().next();
    if (next.done) return;
    this.queue.delete(next.value);
    this.running = true;
    idle(() => {
      void this.render(next.value).finally(() => {
        this.running = false;
        // Changes during a render are waiting in the queue already.
        if (!this.timer) this.run();
      });
    });
  }

  private async render(pageId: PageId) {
    const project = this.project();
    const page = project.pages[pageId];
    if (!page) {
      this.forget(pageId);
      return;
    }
    if (this.fresh(pageId)) return;
    try {
      const dpi = (this.width / project.settings.width) * MM_PER_INCH;
      const blob = await this.renderer.renderPage(project, pageId, { dpi, format: 'png' });
      if (this.disposed) return;
      const old = this.entries.get(pageId);
      this.entries.set(pageId, {
        page,
        settings: project.settings,
        assets: project.assets,
        url: this.urls.create(blob),
      });
      if (old) this.urls.revoke(old.url);
      for (const listener of this.listeners) listener(pageId);
    } catch {
      // The SVG thumbnail stays up.
    }
  }

  private forget(pageId: PageId) {
    const old = this.entries.get(pageId);
    if (old) this.urls.revoke(old.url);
    this.entries.delete(pageId);
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    for (const id of [...this.entries.keys()]) this.forget(id);
    this.queue.clear();
    this.listeners.clear();
  }
}
