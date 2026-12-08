import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentStore, setPageTitle } from '@core/commands';
import { createProject, orderedPageIds, type PageId, type Project } from '@core/model';
import { ThumbnailService, type PageRenderer } from '@services/export';

function setup() {
  const store = new DocumentStore(createProject({ name: 'Thumbs', chapters: 1, pagesPerChapter: 2 }));
  const renders: { pageId: PageId; dpi: number }[] = [];
  const renderer = {
    renderPage: vi.fn(async (_project: Project, pageId: PageId, options: { dpi: number }) => {
      renders.push({ pageId, dpi: options.dpi });
      return new Blob([pageId]);
    }),
  } as unknown as PageRenderer;
  let n = 0;
  const revoked: string[] = [];
  const service = new ThumbnailService(renderer, () => store.project, {
    width: 200,
    debounce: 50,
    urls: { create: () => `blob:${++n}`, revoke: (u) => revoked.push(u) },
  });
  const [a, b] = orderedPageIds(store.project) as [PageId, PageId];
  return { store, service, renders, revoked, a, b };
}

describe('thumbnail service', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders requested pages after a pause, one at a time, at the thumbnail width', async () => {
    const { store, service, renders, a, b } = setup();
    const updated: PageId[] = [];
    service.subscribe((id) => updated.push(id));
    service.request(a);
    service.request(b);
    service.request(a);
    expect(renders).toHaveLength(0);
    await vi.runAllTimersAsync();
    expect(renders.map((r) => r.pageId)).toEqual([a, b]);
    expect(renders[0]!.dpi).toBeCloseTo((200 / store.project.settings.width) * 25.4);
    expect(updated).toEqual([a, b]);
    expect(service.url(a)).toBe('blob:1');
    expect(service.fresh(a)).toBe(true);
    // Up to date: asking again renders nothing.
    service.request(a);
    await vi.runAllTimersAsync();
    expect(renders).toHaveLength(2);
  });

  it('re-renders a page after it changes, keeping the old image until then', async () => {
    const { store, service, renders, revoked, a } = setup();
    service.request(a);
    await vi.runAllTimersAsync();
    store.run(setPageTitle, { pageId: a, title: 'Splash' });
    expect(service.fresh(a)).toBe(false);
    expect(service.url(a)).toBe('blob:1');
    service.request(a);
    await vi.runAllTimersAsync();
    expect(renders).toHaveLength(2);
    expect(service.url(a)).toBe('blob:2');
    expect(revoked).toEqual(['blob:1']);
    service.dispose();
    expect(revoked).toEqual(['blob:1', 'blob:2']);
  });
});
