<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { pagesText } from '../lib/format';
  import ChartColumn from '@lucide/svelte/icons/chart-column';
  import { movePages, setChapterSynopsis } from '@core/commands';
  import {
    PAGE_STATUSES,
    STATUS_LABELS,
    TAG_GROUPS,
    chapterEvents,
    getChapterOfPage,
    matchesFilter,
    orderedPageIds,
    projectStats,
    suggestTags,
    tagIndex,
    type ChapterId,
    type PageFilter,
    type PageId,
    type PageStatus,
    type TagGroup,
  } from '@core/model';
  import { Button, IconButton, PageThumbnail, Slider, TagInput } from '../components';
  import { inReadingOrder, isNoopMove, type MoveTarget } from '../lib/sorter';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import StoryOverview from './StoryOverview.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const uid = $props.id();

  const project = $derived(doc.project);
  const settings = $derived(project.settings);
  const ordered = $derived(orderedPageIds(project));
  const numbers = $derived(new Map(ordered.map((id, i) => [id, i + 1])));
  const counts = $derived(projectStats(project).byStatus);
  const allTags = $derived([...new Set(TAG_GROUPS.flatMap((g) => tagIndex(project, g).map((u) => u.tag)))]);

  let statuses = $state<PageStatus[]>([]);
  let tags = $state<string[]>([]);
  let showOverview = $state(true);
  const filter = $derived<PageFilter>({ statuses, tags });
  const filtering = $derived(statuses.length > 0 || tags.length > 0);
  const matching = $derived(
    new Set(ordered.filter((id) => project.pages[id] && matchesFilter(project.pages[id], filter))),
  );
  const selected = $derived(new Set(editor.selectedPageIds));

  function toggleStatus(status: PageStatus) {
    statuses = statuses.includes(status) ? statuses.filter((s) => s !== status) : [...statuses, status];
  }

  function openInCanvas(id: PageId) {
    editor.openPage(id);
    editor.view = 'canvas';
  }

  function tagsOf(id: PageId): { group: TagGroup; tag: string }[] {
    const page = project.pages[id];
    return page ? TAG_GROUPS.flatMap((group) => page.tags[group].map((tag) => ({ group, tag }))) : [];
  }

  // Ctrl/Cmd + wheel zooms the cards.
  let scroller: HTMLDivElement | undefined = $state();
  $effect(() => {
    const el = scroller;
    if (!el) return;
    const onwheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setCardSize(editor.storyboardCard * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    };
    el.addEventListener('wheel', onwheel, { passive: false });
    return () => el.removeEventListener('wheel', onwheel);
  });

  function setCardSize(px: number) {
    editor.storyboardCard = Math.round(Math.min(360, Math.max(110, px)));
    editor.persistLayout();
  }

  // ---------- drag and drop ----------

  let dragIds = $state.raw<PageId[] | null>(null);
  let drop = $state.raw<{ target: MoveTarget; pageId?: PageId; after?: boolean } | null>(null);

  function ondragstart(e: DragEvent, id: PageId) {
    if (!selected.has(id)) editor.openPage(id);
    dragIds = inReadingOrder(project, editor.selectedPageIds.length ? editor.selectedPageIds : [id]);
    if (!e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragIds.join(','));
  }

  function ondragover(e: DragEvent) {
    if (!dragIds) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const el = e.target as HTMLElement;
    const card = el.closest<HTMLElement>('[data-page-id]');
    if (card) {
      const id = card.dataset.pageId as PageId;
      const chapter = getChapterOfPage(project, id);
      if (!chapter) return;
      const r = card.getBoundingClientRect();
      const after = e.clientX > r.left + r.width / 2;
      const i = chapter.pageIds.indexOf(id);
      drop = { target: { chapterId: chapter.id, index: after ? i + 1 : i }, pageId: id, after };
      return;
    }
    const zone = el.closest<HTMLElement>('[data-chapter-drop]');
    const chapter = zone && project.chapters.find((c) => c.id === zone.dataset.chapterDrop);
    drop = chapter ? { target: { chapterId: chapter.id, index: chapter.pageIds.length } } : null;
  }

  function ondrop(e: DragEvent) {
    e.preventDefault();
    const ids = dragIds;
    const target = drop?.target;
    dragIds = null;
    drop = null;
    if (ids && target && !isNoopMove(project, ids, target)) doc.run(movePages, { pageIds: ids, ...target });
  }

  function ondragend() {
    dragIds = null;
    drop = null;
  }

  function synopsisInput(chapterId: ChapterId, synopsis: string) {
    doc.run(setChapterSynopsis, { chapterId, synopsis });
  }
</script>

<section class="storyboard" aria-label={tr('Storyboard')}>
  <div class="toolbar">
    <div class="statuses" role="group" aria-label={tr('Filter by status')}>
      {#each PAGE_STATUSES as status (status)}
        <button
          type="button"
          class="status-chip"
          aria-pressed={statuses.includes(status)}
          style:--status="var(--color-status-{status})"
          onclick={() => toggleStatus(status)}
        >
          <span class="dot"></span>
          {tx(`${STATUS_LABELS[status]}||status`)}
          <span class="count">{counts[status]}</span>
        </button>
      {/each}
    </div>
    <div class="tag-filter">
      <TagInput
        label={tr('Filter by tag')}
        {tags}
        placeholder={tr('Character, place or event…')}
        suggest={(q, current) => suggestTags(allTags, q, current)}
        onchange={(next) => (tags = next)}
      />
    </div>
    {#if filtering}
      <span class="matches" aria-live="polite">{tr('{0} of {1} pages', matching.size, ordered.length)}</span>
      <Button
        size="sm"
        variant="ghost"
        onclick={() => {
          statuses = [];
          tags = [];
        }}
      >
        {tr('Clear filters')}
      </Button>
    {/if}
    <div class="spacer"></div>
    <div class="size">
      <Slider
        label={tr('Card size')}
        value={editor.storyboardCard}
        min={110}
        max={360}
        step={10}
        unit="px"
        precision={0}
        oninput={setCardSize}
      />
    </div>
    <IconButton
      icon={ChartColumn}
      label={showOverview ? tr('Hide stats') : tr('Show stats')}
      active={showOverview}
      onclick={() => (showOverview = !showOverview)}
    />
  </div>

  <div class="scroll" bind:this={scroller} role="presentation" {ondragover} {ondrop}>
    {#if showOverview}<StoryOverview />{/if}

    {#each project.chapters as chapter (chapter.id)}
      {@const events = chapterEvents(project, chapter.id)}
      {@const visible = chapter.pageIds.filter((id) => matching.has(id))}
      <section class="chapter" aria-labelledby="{uid}-{chapter.id}">
        <header>
          <span class="chapter-dot" style:background={chapter.color}></span>
          <h3 id="{uid}-{chapter.id}">{chapter.title || tr('Untitled chapter')}</h3>
          <span class="meta">{pagesText(chapter.pageIds.length)}</span>
        </header>

        <div class="outline">
          <textarea
            rows="2"
            aria-label={tr('Synopsis for {0}', chapter.title)}
            placeholder={tr('Chapter synopsis: what happens, whose story it is…')}
            value={chapter.synopsis}
            oninput={(e) => synopsisInput(chapter.id, e.currentTarget.value)}
            onblur={() => doc.store.breakMerge()}></textarea>
          {#if events.length}
            <ul class="events" aria-label={tr('Events in {0}', chapter.title)}>
              {#each events as event (event.tag)}
                <li>
                  <span class="event-dot"></span>
                  {event.tag}
                  <small>p. {event.pages.join(', ')}</small>
                </li>
              {/each}
            </ul>
          {/if}
        </div>

        <div class="grid" data-chapter-drop={chapter.id} style:--card-w="{editor.storyboardCard}px">
          {#each visible as id (id)}
            {@const page = project.pages[id]}
            {@const n = numbers.get(id) ?? 0}
            {@const chips = tagsOf(id)}
            {#if page}
              <button
                type="button"
                class="card"
                class:current={editor.currentPageId === id}
                class:selected={selected.has(id)}
                class:dragging={dragIds?.includes(id)}
                class:drop-before={drop?.pageId === id && !drop.after}
                class:drop-after={drop?.pageId === id && drop.after}
                aria-label={tr(
                  'Page {0}{1}, {2}',
                  n,
                  page.title ? `, ${page.title}` : '',
                  tx(`${STATUS_LABELS[page.status]}||status`),
                )}
                aria-pressed={selected.has(id)}
                data-page-id={id}
                draggable="true"
                style:--status="var(--color-status-{page.status})"
                onclick={(e) =>
                  editor.clickPage(id, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey }, ordered)}
                ondblclick={() => openInCanvas(id)}
                ondragstart={(e) => ondragstart(e, id)}
                {ondragend}
              >
                <span class="strip"></span>
                <span class="thumb" style:aspect-ratio="{settings.width} / {settings.height}">
                  <PageThumbnail {page} {settings} />
                </span>
                <span class="caption">
                  <strong>{n}</strong>
                  <span class="title">{page.title || tr('Untitled')}</span>
                  <span class="status">{tx(`${STATUS_LABELS[page.status]}||status`)}</span>
                </span>
                {#if chips.length}
                  <span class="chips">
                    {#each chips.slice(0, 4) as chip (chip.group + chip.tag)}
                      <span class="chip" style:--tone="var(--color-tag-{chip.group})">{chip.tag}</span>
                    {/each}
                    {#if chips.length > 4}<span class="chip more">+{chips.length - 4}</span>{/if}
                  </span>
                {/if}
              </button>
            {/if}
          {:else}
            <div class="empty" class:target={drop?.target.chapterId === chapter.id && !drop.pageId}>
              {chapter.pageIds.length ? tr('No pages match the filters') : tr('Drop pages here')}
            </div>
          {/each}
        </div>
      </section>
    {/each}
  </div>
</section>

<style>
  .storyboard {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--color-backdrop);
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4) var(--space-6);
    padding: var(--space-4) var(--space-8);
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .statuses {
    display: flex;
    gap: var(--space-2);
  }
  .status-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    height: 28px;
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: transparent;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    cursor: pointer;
  }
  .status-chip:hover {
    color: var(--color-text);
    border-color: var(--color-border-strong);
  }
  .status-chip[aria-pressed='true'] {
    border-color: var(--color-accent);
    background: var(--color-accent-soft);
    color: var(--color-text);
  }
  .status-chip .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--status);
  }
  .status-chip .count {
    font-variant-numeric: tabular-nums;
    color: var(--color-text-subtle);
  }
  .tag-filter {
    width: 260px;
  }
  .tag-filter :global(.label) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .matches {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .spacer {
    flex: 1;
  }
  .size {
    width: 200px;
  }
  .scroll {
    flex: 1;
    overflow: auto;
    padding-bottom: var(--space-10);
  }
  .chapter {
    padding: var(--space-8) var(--space-8) 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-3);
  }
  .chapter-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  h3 {
    font-size: var(--text-lg);
    font-weight: var(--weight-semibold);
  }
  .meta {
    font-size: var(--text-sm);
    color: var(--color-text-subtle);
  }
  .outline {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    max-width: 760px;
    margin-bottom: var(--space-5);
  }
  .outline textarea {
    padding: var(--space-3) var(--space-4);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: var(--color-surface);
    font-size: var(--text-md);
    color: var(--color-text);
    resize: vertical;
  }
  .outline textarea:hover {
    border-color: var(--color-border);
  }
  .outline textarea:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .events {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-sm);
  }
  .events li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .event-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-tag-events);
  }
  .events small {
    color: var(--color-text-subtle);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, var(--card-w));
    gap: var(--space-6);
    min-height: 60px;
  }
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    width: var(--card-w);
    padding: var(--space-3) var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface);
    text-align: left;
    cursor: pointer;
    content-visibility: auto;
    contain-intrinsic-size: auto var(--card-w) auto calc(var(--card-w) * 1.6);
  }
  .card:hover {
    border-color: var(--color-border-strong);
  }
  .card.selected {
    border-color: var(--color-focus);
    background: var(--color-accent-soft);
  }
  .card.current {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }
  .card.dragging {
    opacity: 0.4;
  }
  .strip {
    position: absolute;
    top: 0;
    left: var(--space-5);
    right: var(--space-5);
    height: 3px;
    border-radius: 0 0 3px 3px;
    background: var(--status);
  }
  .thumb {
    display: block;
    width: 100%;
    margin-top: var(--space-2);
    box-shadow:
      0 0 0 1px var(--color-border),
      var(--shadow-sm);
  }
  .caption {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    min-width: 0;
    font-size: var(--text-sm);
  }
  .caption strong {
    font-variant-numeric: tabular-nums;
  }
  .caption .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-muted);
  }
  .caption .status {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    max-width: 100%;
    padding: 0 var(--space-2);
    border-radius: var(--radius-full);
    background: var(--color-surface-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .chip::before {
    content: '';
    flex: none;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--tone);
  }
  .chip.more::before {
    display: none;
  }
  .card.drop-before::before,
  .card.drop-after::after {
    content: '';
    position: absolute;
    top: var(--space-3);
    bottom: var(--space-3);
    width: 3px;
    border-radius: var(--radius-full);
    background: var(--color-accent);
  }
  .card.drop-before::before {
    left: calc(-1 * var(--space-4));
  }
  .card.drop-after::after {
    right: calc(-1 * var(--space-4));
  }
  .empty {
    grid-column: 1 / -1;
    display: grid;
    place-items: center;
    min-height: 80px;
    border: 1px dashed var(--color-border-strong);
    border-radius: var(--radius-lg);
    font-size: var(--text-sm);
    color: var(--color-text-subtle);
  }
  .empty.target {
    border-color: var(--color-accent);
    background: var(--color-accent-soft);
  }
</style>
