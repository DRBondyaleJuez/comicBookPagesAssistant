<script lang="ts">
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Copy from '@lucide/svelte/icons/copy';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import {
    addChapter,
    addPage,
    duplicatePages,
    removeChapter,
    removePages,
    setChapterCollapsed,
  } from '@core/commands';
  import { getChapterOfPage, orderedPageIds, type ChapterId, type PageId } from '@core/model';
  import { ContextMenu, IconButton, type MenuItem } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const project = $derived(doc.project);
  const numbers = $derived(new Map(orderedPageIds(project).map((id, i) => [id, i + 1])));
  const aspect = $derived(project.settings.width / project.settings.height);

  let menu = $state<{ open: boolean; x: number; y: number; items: MenuItem[] }>({
    open: false,
    x: 0,
    y: 0,
    items: [],
  });

  function addPageAfterCurrent() {
    const current = editor.currentPageId;
    const chapter = current ? getChapterOfPage(project, current) : project.chapters.at(-1);
    if (!chapter) return;
    const index = current ? chapter.pageIds.indexOf(current) + 1 : undefined;
    const result = doc.run(addPage, { chapterId: chapter.id, index });
    if (result) editor.currentPageId = result.pageIds[0] ?? editor.currentPageId;
  }

  function newChapter() {
    const result = doc.run(addChapter, {});
    if (result?.pageIds[0]) editor.currentPageId = result.pageIds[0];
  }

  function openPageMenu(e: MouseEvent, pageId: PageId) {
    e.preventDefault();
    editor.currentPageId = pageId;
    menu = {
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: 'Duplicate page',
          icon: Copy,
          run: () => {
            const r = doc.run(duplicatePages, { pageIds: [pageId] });
            if (r?.pageIds[0]) editor.currentPageId = r.pageIds[0];
          },
        },
        { kind: 'separator' },
        {
          label: 'Delete page',
          icon: Trash2,
          danger: true,
          run: () => doc.run(removePages, { pageIds: [pageId] }),
        },
      ],
    };
  }

  function openChapterMenu(e: MouseEvent, chapterId: ChapterId) {
    e.preventDefault();
    const only = project.chapters.length === 1;
    menu = {
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: 'Add page to chapter',
          icon: Plus,
          run: () => {
            const r = doc.run(addPage, { chapterId });
            if (r?.pageIds[0]) editor.currentPageId = r.pageIds[0];
          },
        },
        { kind: 'separator' },
        {
          label: 'Delete chapter, keep pages',
          icon: Trash2,
          disabled: only,
          run: () => doc.run(removeChapter, { chapterId, deletePages: false }),
        },
        {
          label: 'Delete chapter and pages',
          icon: Trash2,
          danger: true,
          disabled: only,
          run: () => doc.run(removeChapter, { chapterId, deletePages: true }),
        },
      ],
    };
  }
</script>

<nav class="pages" aria-label="Pages">
  <header>
    <h2>Pages</h2>
    <div class="actions">
      <IconButton icon={FolderPlus} label="Add chapter" size="sm" onclick={newChapter} />
      <IconButton icon={Plus} label="Add page after current" size="sm" onclick={addPageAfterCurrent} />
    </div>
  </header>

  <div class="scroll">
    {#each project.chapters as chapter (chapter.id)}
      <section class="chapter">
        <button
          type="button"
          class="chapter-head"
          aria-expanded={!chapter.collapsed}
          onclick={() =>
            doc.run(setChapterCollapsed, { chapterId: chapter.id, collapsed: !chapter.collapsed })}
          oncontextmenu={(e) => openChapterMenu(e, chapter.id)}
        >
          <span class="chev" class:open={!chapter.collapsed}>
            <ChevronRight size={13} aria-hidden="true" />
          </span>
          <span class="dot" style:background={chapter.color}></span>
          <span class="chapter-title">{chapter.title || 'Untitled chapter'}</span>
          <span class="count">{chapter.pageIds.length}</span>
        </button>

        {#if !chapter.collapsed}
          <ul>
            {#each chapter.pageIds as pageId (pageId)}
              {@const page = project.pages[pageId]}
              <li>
                <button
                  type="button"
                  class="page"
                  class:current={editor.currentPageId === pageId}
                  aria-current={editor.currentPageId === pageId ? 'page' : undefined}
                  onclick={() => (editor.currentPageId = pageId)}
                  oncontextmenu={(e) => openPageMenu(e, pageId)}
                >
                  <span class="num">{numbers.get(pageId)}</span>
                  <span class="thumb" style:aspect-ratio={aspect} style:--chapter={chapter.color}></span>
                  <span class="title">{page?.title || `Page ${numbers.get(pageId)}`}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/each}
  </div>
</nav>

<ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} items={menu.items} />

<style>
  .pages {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--color-surface);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 40px;
    padding: 0 var(--space-4) 0 var(--space-6);
    border-bottom: 1px solid var(--color-border);
  }
  h2 {
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }
  .actions {
    display: flex;
    gap: var(--space-1);
  }
  .scroll {
    flex: 1;
    overflow: auto;
    padding: var(--space-3) 0 var(--space-8);
  }
  .chapter-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    height: 30px;
    padding: 0 var(--space-6) 0 var(--space-3);
    border: 0;
    background: transparent;
    font-size: var(--text-md);
    font-weight: var(--weight-semibold);
    text-align: left;
    cursor: pointer;
  }
  .chapter-head:hover {
    background: var(--color-surface-2);
  }
  .chev {
    display: inline-grid;
    color: var(--color-text-subtle);
    transition: transform var(--duration-normal) var(--ease-out);
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
  }
  .chapter-title {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--color-text-subtle);
  }
  ul {
    margin: 0;
    padding: var(--space-2) 0 var(--space-4);
    list-style: none;
  }
  .page {
    display: grid;
    grid-template-columns: 22px 40px 1fr;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
    padding: var(--space-2) var(--space-6) var(--space-2) var(--space-3);
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .page:hover {
    background: var(--color-surface-2);
  }
  .page.current {
    background: var(--color-accent-soft);
  }
  .num {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: var(--color-text-subtle);
  }
  .thumb {
    width: 40px;
    border-radius: 2px;
    background: var(--color-paper);
    box-shadow:
      inset 0 0 0 3px var(--color-paper),
      inset 0 0 0 4px var(--color-ink),
      var(--shadow-sm);
    border-left: 2px solid var(--chapter);
  }
  .current .thumb {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-muted);
  }
  .current .title {
    color: var(--color-text);
    font-weight: var(--weight-medium);
  }
</style>
