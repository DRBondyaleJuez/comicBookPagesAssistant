<script lang="ts">
  import { tr } from '@ui/i18n';
  import X from '@lucide/svelte/icons/x';
  import { spreadsOf } from '@core/layout';
  import { getChapterOfPage, orderedPageIds, type PageId } from '@core/model';
  import { IconButton, PageThumbnail, Select, Slider, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getPageImageContext } from '../stores/pageImages.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const images = getPageImageContext();

  const ALL = '__all__';
  const project = $derived(doc.project);
  const settings = $derived(project.settings);
  let chapterId = $state<string>(
    (editor.currentPageId && getChapterOfPage(doc.project, editor.currentPageId)?.id) || ALL,
  );
  /** Page width on screen, px. */
  let size = $state(180);
  let asSpreads = $state(true);

  const allIds = $derived(orderedPageIds(project));
  const pageIds = $derived(
    chapterId === ALL ? allIds : (project.chapters.find((c) => c.id === chapterId)?.pageIds ?? allIds),
  );
  /** Spreads follow the whole book, so a chapter that starts on a left page keeps its gap. */
  const rows = $derived.by(() => {
    if (!asSpreads) return pageIds.map((id) => ({ left: id, right: null as PageId | null, single: true }));
    const shown = new Set(pageIds);
    return spreadsOf(allIds, settings.readingDirection, settings.firstPageAlone)
      .filter((s) => (s.left && shown.has(s.left)) || (s.right && shown.has(s.right)))
      .map((s) => ({
        left: s.left && shown.has(s.left) ? s.left : null,
        right: s.right && shown.has(s.right) ? s.right : null,
        single: false,
      }));
  });
  const height = $derived((size * settings.height) / settings.width);

  function open(id: PageId) {
    editor.view = 'canvas';
    editor.openPage(id);
    editor.overviewOpen = false;
  }

  function onwheel(e: WheelEvent) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    size = Math.round(Math.min(480, Math.max(90, size * (e.deltaY < 0 ? 1.1 : 1 / 1.1))));
  }

  function onkeydowncapture(e: KeyboardEvent) {
    if (e.key !== 'Escape' || (e.target as HTMLElement | null)?.closest('dialog[open]')) return;
    e.preventDefault();
    e.stopPropagation();
    editor.overviewOpen = false;
  }
</script>

<svelte:window {onkeydowncapture} />

<section class="overview" aria-label={tr('Chapter overview')}>
  <header>
    <h2>{tr('Overview')}</h2>
    <Select
      label={tr('Chapter')}
      hideLabel
      width="220px"
      bind:value={chapterId}
      options={[
        { value: ALL, label: tr('All pages') },
        ...project.chapters.map((c) => ({ value: c.id as string, label: c.title })),
      ]}
    />
    <div class="size">
      <Slider label={tr('Page size')} bind:value={size} min={90} max={480} step={10} unit="px" />
    </div>
    <Toggle label={tr('Spreads')} bind:checked={asSpreads} />
    <span class="spacer"></span>
    <IconButton icon={X} label={tr('Close overview')} onclick={() => (editor.overviewOpen = false)} />
  </header>
  <div class="grid" {onwheel} style:--w="{size}px" style:--h="{height}px">
    {#each rows as row, r (r)}
      <div class="spread" class:single={row.single}>
        {#each row.single ? [row.left] : [row.left, row.right] as id, slot (slot)}
          {#if id}
            {@const page = project.pages[id]}
            {@const url = images.url(id, size)}
            {@const n = allIds.indexOf(id) + 1}
            <button
              type="button"
              class="page"
              class:current={id === editor.currentPageId}
              aria-label={tr('Open page {0}{1}', n, page?.title ? `, ${page.title}` : '')}
              aria-current={id === editor.currentPageId ? 'page' : undefined}
              onclick={() => open(id)}
            >
              <span class="sheet">
                {#if url}
                  <img src={url} alt="" />
                {:else if page}
                  <PageThumbnail {page} {settings} />
                {/if}
              </span>
              <span class="label">{n}{page?.title ? ` · ${page.title}` : ''}</span>
            </button>
          {:else}
            <span class="page empty" aria-hidden="true"></span>
          {/if}
        {/each}
      </div>
    {/each}
  </div>
</section>

<style>
  .overview {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    background: var(--color-backdrop);
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4) var(--space-6);
    padding: var(--space-4) var(--space-6);
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  h2 {
    margin: 0;
    font-size: var(--text-md);
  }
  .size {
    width: 160px;
  }
  .spacer {
    flex: 1;
  }
  .grid {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-wrap: wrap;
    align-content: flex-start;
    gap: var(--space-9) var(--space-8);
    padding: var(--space-8);
  }
  .spread {
    display: flex;
  }
  .page {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    width: var(--w);
    padding: 0;
    border: none;
    background: none;
    color: var(--color-text-muted);
    font: inherit;
    font-size: var(--text-xs);
    text-align: left;
    cursor: pointer;
  }
  .page.empty {
    cursor: default;
  }
  .sheet {
    display: block;
    width: var(--w);
    height: var(--h);
    overflow: hidden;
    background: var(--color-paper);
    box-shadow: var(--shadow-sm);
  }
  .sheet img,
  .sheet :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .page:hover .sheet,
  .page:focus-visible .sheet {
    outline: 2px solid var(--color-border-strong);
  }
  .page.current .sheet {
    outline: 2px solid var(--color-accent);
  }
  .page.current .label {
    color: var(--color-text);
  }
  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
