import { getContext, setContext } from 'svelte';
import type { Page, PageId, ProjectSettings } from '@core/model';
import { PageRenderer } from '@services/export';
import type { DocumentState } from './document.svelte';

const KEY = Symbol('pageImages');

/** Rendered widths in px; a request uses the smallest that is at least as wide. */
const WIDTHS = [480, 960, 1600, 2400] as const;

interface Entry {
  page: Page;
  settings: ProjectSettings;
  width: number;
  url: string;
}

/**
 * Whole-page images at screen resolution for the spread view, onion skin,
 * chapter overview and reader. Rendered one at a time by the export renderer
 * and kept per page; an edited page keeps showing its last image until the
 * new one is ready, so nothing flickers.
 */
export class PageImageState {
  private version = $state(0);
  // Bookkeeping, not state: readers re-run through `version`.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private readonly entries = new Map<PageId, Entry>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private readonly queue = new Map<PageId, number>();
  private running = false;
  private disposed = false;
  private readonly renderer: PageRenderer;

  constructor(
    private readonly doc: DocumentState,
    resolveUrl: (hash: string) => Promise<string | undefined>,
  ) {
    this.renderer = new PageRenderer({ resolveUrl, maxImageSize: 2400 });
  }

  /** The page's image URL for a display width (px), or null until one is ready. Schedules a render when stale. */
  url(pageId: PageId, displayWidth: number): string | null {
    void this.version;
    const page = this.doc.project.pages[pageId];
    if (!page) return null;
    const want = WIDTHS.find((w) => w >= displayWidth * (globalThis.devicePixelRatio || 1)) ?? WIDTHS.at(-1)!;
    const entry = this.entries.get(pageId);
    const fresh = entry && entry.page === page && entry.settings === this.doc.project.settings;
    if (!fresh || entry.width < want) this.schedule(pageId, Math.max(want, fresh ? 0 : (entry?.width ?? 0)));
    return entry?.url ?? null;
  }

  private schedule(pageId: PageId, width: number) {
    const queued = this.queue.get(pageId);
    if (queued !== undefined && queued >= width) return;
    this.queue.set(pageId, width);
    // Let a burst of edits settle before rendering.
    if (!this.running) setTimeout(() => void this.run(), 120);
  }

  private async run() {
    if (this.running || this.disposed) return;
    this.running = true;
    try {
      while (this.queue.size && !this.disposed) {
        const [pageId, width] = this.queue.entries().next().value as [PageId, number];
        this.queue.delete(pageId);
        const project = this.doc.project;
        const page = project.pages[pageId];
        if (!page) continue;
        const entry = this.entries.get(pageId);
        if (entry && entry.page === page && entry.settings === project.settings && entry.width >= width)
          continue;
        try {
          const dpi = (width / project.settings.width) * 25.4;
          const blob = await this.renderer.renderPage(project, pageId, { dpi, format: 'jpeg', quality: 0.9 });
          if (this.disposed) return;
          const url = URL.createObjectURL(blob);
          if (entry) URL.revokeObjectURL(entry.url);
          this.entries.set(pageId, { page, settings: project.settings, width, url });
          this.version++;
        } catch {
          // A page that cannot render (too large, missing image) shows nothing.
        }
      }
    } finally {
      this.running = false;
    }
  }

  dispose() {
    this.disposed = true;
    for (const e of this.entries.values()) URL.revokeObjectURL(e.url);
    this.entries.clear();
    this.renderer.dispose();
  }
}

export function setPageImageContext(state: PageImageState): PageImageState {
  return setContext(KEY, state);
}

export function getPageImageContext(): PageImageState {
  return getContext<PageImageState>(KEY);
}
