<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { untrack } from 'svelte';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Copy from '@lucide/svelte/icons/copy';
  import CopyPlus from '@lucide/svelte/icons/copy-plus';
  import Download from '@lucide/svelte/icons/download';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import LayoutGrid from '@lucide/svelte/icons/layout-grid';
  import List from '@lucide/svelte/icons/list';
  import MoreHorizontal from '@lucide/svelte/icons/ellipsis';
  import PencilLine from '@lucide/svelte/icons/pencil-line';
  import Plus from '@lucide/svelte/icons/plus';
  import LayoutTemplate from '@lucide/svelte/icons/layout-template';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import {
    addChapter,
    addPage,
    duplicateChapter,
    duplicatePages,
    movePages,
    removeChapter,
    removePages,
    renameChapter,
    reorderChapter,
    setChapterCollapsed,
    setChapterColor,
  } from '@core/commands';
  import {
    CHAPTER_COLORS,
    getChapterOfPage,
    orderedPageIds,
    type ChapterId,
    type PageId,
    STATUS_LABELS,
  } from '@core/model';
  import { ContextMenu, IconButton, PageThumbnail, toasts, tooltip, type MenuItem } from '../components';
  import { formatBytes, pagesText } from '../lib/format';
  import { getWeightContext } from '../stores/weight.svelte';
  import { wordWarnings } from '@core/lettering';
  import {
    buildRows,
    chapterDropIndex,
    inReadingOrder,
    isNoopMove,
    nudgeTarget,
    selectRange,
    visibleRange,
    type MoveTarget,
  } from '../lib/sorter';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const uid = $props.id();

  const HEADER_H = 34;
  const LIST_THUMB_W = 46;
  const PAD = 8;

  const project = $derived(doc.project);
  const settings = $derived(project.settings);
  const aspect = $derived(settings.width / settings.height);
  const view = $derived(editor.sorterView);

  let scroller: HTMLDivElement | undefined = $state();
  let scrollTop = $state(0);
  let viewport = $state(600);
  let width = $state(240);

  const listThumbH = $derived(LIST_THUMB_W / aspect);
  const gridThumbW = $derived(Math.max(40, (width - PAD * 2 - PAD) / 2 - PAD * 2));
  const gridThumbH = $derived(gridThumbW / aspect);
  const pageRowHeight = $derived(
    view === 'grid' ? Math.round(gridThumbH + 34 + PAD) : Math.round(Math.max(listThumbH, 40) + 12),
  );

  const layout = $derived(
    buildRows(project, { columns: view === 'grid' ? 2 : 1, headerHeight: HEADER_H, pageRowHeight }),
  );
  const range = $derived(visibleRange(layout, scrollTop, viewport));
  const visible = $derived(
    layout.rows.slice(range[0], range[1]).map((row, i) => ({ row, top: layout.offsets[range[0] + i] ?? 0 })),
  );

  const ordered = $derived(orderedPageIds(project));
  const numbers = $derived(new Map(ordered.map((id, i) => [id, i + 1])));
  const chapterIndex = $derived(new Map(project.chapters.map((c, i) => [c.id, i])));
  /** Pages the keyboard can reach: those in expanded chapters. */
  const navigable = $derived(project.chapters.flatMap((c) => (c.collapsed ? [] : c.pageIds)));
  const selected = $derived(new Set(editor.selectedPageIds));

  // ---------- selection ----------

  function focusList() {
    scroller?.focus({ preventScroll: true });
  }

  function clickPage(e: MouseEvent, id: PageId) {
    focusList();
    editor.clickPage(id, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey }, ordered);
  }

  /** Selection in reading order, falling back to the current page. */
  function selection(): PageId[] {
    const ids = inReadingOrder(project, editor.selectedPageIds);
    if (ids.length) return ids;
    return editor.currentPageId ? [editor.currentPageId] : [];
  }

  function moveFocus(delta: number, extend: boolean) {
    const current = editor.currentPageId;
    if (!navigable.length) return;
    const at = current ? navigable.indexOf(current) : -1;
    const next = navigable[Math.min(navigable.length - 1, Math.max(0, at < 0 ? 0 : at + delta))];
    if (!next) return;
    goTo(next, extend);
  }

  function goTo(id: PageId, extend: boolean) {
    if (extend) {
      editor.currentPageId = id;
      editor.selectedPageIds = selectRange(ordered, editor.selectionAnchor ?? id, id);
    } else {
      editor.openPage(id);
    }
    reveal(id);
  }

  /** Scroll so a page's row is fully visible. */
  function reveal(id: PageId) {
    if (!scroller) return;
    const index = layout.rows.findIndex((r) => r.kind === 'pages' && r.pageIds.includes(id));
    const row = layout.rows[index];
    const top = layout.offsets[index];
    if (!row || top === undefined) return;
    if (top - HEADER_H < scroller.scrollTop) scroller.scrollTop = Math.max(0, top - HEADER_H);
    else if (top + row.height > scroller.scrollTop + viewport)
      scroller.scrollTop = top + row.height - viewport;
  }

  // Keep the current page in view when it changes (keyboard, other panels, undo).
  $effect(() => {
    const id = editor.currentPageId;
    if (id) untrack(() => reveal(id));
  });

  // ---------- actions ----------

  function addPageAfterSelection() {
    const ids = selection();
    const last = ids.at(-1);
    const chapter = last ? getChapterOfPage(project, last) : project.chapters.at(-1);
    if (!chapter) return;
    const index = last ? chapter.pageIds.indexOf(last) + 1 : chapter.pageIds.length;
    const result = doc.run(addPage, { chapterId: chapter.id, index });
    if (result?.pageIds[0]) editor.openPage(result.pageIds[0]);
  }

  function newChapter() {
    const result = doc.run(addChapter, {});
    if (result?.pageIds[0]) editor.openPage(result.pageIds[0]);
  }

  function duplicateSelection() {
    const ids = selection();
    if (!ids.length) return;
    const result = doc.run(duplicatePages, { pageIds: ids });
    if (!result?.pageIds.length) return;
    editor.selectedPageIds = result.pageIds;
    editor.currentPageId = result.pageIds[0] ?? null;
    editor.selectionAnchor = editor.currentPageId;
  }

  function deleteSelection() {
    const ids = selection();
    if (!ids.length) return;
    const gone = new Set(ids);
    const lastIndex = ordered.indexOf(ids.at(-1)!);
    const neighbor =
      ordered.slice(lastIndex + 1).find((id) => !gone.has(id)) ??
      ordered
        .slice(0, lastIndex)
        .reverse()
        .find((id) => !gone.has(id));
    const before = doc.project;
    doc.run(removePages, { pageIds: ids });
    if (doc.project === before) return;
    if (neighbor) editor.openPage(neighbor);
    toasts.show(ids.length > 1 ? `Deleted ${ids.length} pages` : 'Deleted page', {
      action: { label: 'Undo', run: () => doc.undo() },
    });
  }

  function moveSelection(target: MoveTarget | null) {
    const ids = selection();
    if (!target || !ids.length || isNoopMove(project, ids, target)) return;
    doc.run(movePages, { pageIds: ids, ...target });
    if (editor.currentPageId) reveal(editor.currentPageId);
  }

  function nudge(dir: -1 | 1) {
    moveSelection(nudgeTarget(project, selection(), dir));
  }

  function toggleChapter(chapterId: ChapterId, collapsed: boolean) {
    doc.run(setChapterCollapsed, { chapterId, collapsed });
  }

  // ---------- chapter rename ----------

  let renaming = $state<ChapterId | null>(null);

  function commitRename(chapterId: ChapterId, value: string) {
    if (renaming !== chapterId) return;
    renaming = null;
    const title = value.trim();
    const chapter = project.chapters.find((c) => c.id === chapterId);
    if (chapter && title && title !== chapter.title) doc.run(renameChapter, { chapterId, title });
  }

  function focusSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  // ---------- menus ----------

  let menu = $state<{ open: boolean; x: number; y: number; items: MenuItem[]; label: string }>({
    open: false,
    x: 0,
    y: 0,
    items: [],
    label: '',
  });

  function chapterItems(chapterId: ChapterId): MenuItem[] {
    const chapter = project.chapters.find((c) => c.id === chapterId);
    if (!chapter) return [];
    const only = project.chapters.length === 1;
    return [
      { label: 'Rename', icon: PencilLine, run: () => (renaming = chapterId) },
      {
        label: 'Add page',
        icon: Plus,
        run: () => {
          const r = doc.run(addPage, { chapterId });
          if (r?.pageIds[0]) editor.openPage(r.pageIds[0]);
        },
      },
      {
        label: 'Duplicate chapter',
        icon: CopyPlus,
        run: () => {
          const r = doc.run(duplicateChapter, { chapterId });
          if (r?.pageIds[0]) editor.openPage(r.pageIds[0]);
        },
      },
      {
        kind: 'swatches',
        label: 'Chapter color',
        colors: CHAPTER_COLORS,
        selected: chapter.color,
        run: (color) => doc.run(setChapterColor, { chapterId, color }),
      },
      { kind: 'separator' },
      {
        label: 'Export chapter…',
        icon: Download,
        run: () => {
          editor.exportChapterId = chapterId;
          editor.exportOpen = true;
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
        run: () => {
          const before = doc.project;
          doc.run(removeChapter, { chapterId, deletePages: true });
          if (doc.project !== before) {
            toasts.show(`Deleted “${chapter.title}”`, { action: { label: 'Undo', run: () => doc.undo() } });
          }
        },
      },
    ];
  }

  function openChapterMenu(x: number, y: number, chapterId: ChapterId) {
    menu = { open: true, x, y, items: chapterItems(chapterId), label: 'Chapter actions' };
  }

  function openPageMenu(e: MouseEvent, id: PageId) {
    e.preventDefault();
    if (!selected.has(id)) editor.openPage(id);
    const ids = selection();
    const many = ids.length > 1;
    const own = new Set(ids.map((p) => getChapterOfPage(project, p)?.id));
    const items: MenuItem[] = [
      { label: 'Add page after', icon: Plus, run: addPageAfterSelection },
      {
        label: many ? `Apply layout template to ${ids.length} pages…` : 'Apply layout template…',
        icon: LayoutTemplate,
        run: () => {
          editor.assetsOpen = false;
          editor.templatesOpen = true;
        },
      },
      {
        label: many ? `Duplicate ${ids.length} pages` : 'Duplicate page',
        icon: Copy,
        shortcut: 'Ctrl+D',
        run: duplicateSelection,
      },
      { kind: 'separator' },
      {
        label: 'Move up',
        icon: ArrowUp,
        shortcut: 'Ctrl+Shift+↑',
        disabled: !nudgeTarget(project, ids, -1),
        run: () => nudge(-1),
      },
      {
        label: 'Move down',
        icon: ArrowDown,
        shortcut: 'Ctrl+Shift+↓',
        disabled: !nudgeTarget(project, ids, 1),
        run: () => nudge(1),
      },
      { kind: 'label', label: 'Move to chapter' },
      ...project.chapters.map((c): MenuItem => ({
        label: c.title || tr('Untitled chapter'),
        raw: true,
        checked: own.size === 1 && own.has(c.id),
        run: () => moveSelection({ chapterId: c.id, index: c.pageIds.length }),
      })),
      { kind: 'separator' },
      {
        label: many ? `Delete ${ids.length} pages` : 'Delete page',
        icon: Trash2,
        shortcut: 'Del',
        danger: true,
        disabled: ids.length >= ordered.length,
        run: deleteSelection,
      },
    ];
    menu = { open: true, x: e.clientX, y: e.clientY, items, label: 'Page actions' };
  }

  // ---------- keyboard ----------

  function onkeydown(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    const mod = e.ctrlKey || e.metaKey;
    const rowStep = view === 'grid' ? 2 : 1;
    let handled = true;
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const dir = e.key === 'ArrowUp' ? -1 : 1;
        if (mod && e.shiftKey) nudge(dir);
        else moveFocus(dir * rowStep, e.shiftKey);
        break;
      }
      case 'ArrowLeft':
      case 'ArrowRight':
        if (view === 'grid') moveFocus(e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
        else handled = false;
        break;
      case 'Home':
        if (navigable[0]) goTo(navigable[0], e.shiftKey);
        break;
      case 'End':
        if (navigable.at(-1)) goTo(navigable.at(-1)!, e.shiftKey);
        break;
      case 'Enter':
        if (editor.currentPageId) {
          editor.openPage(editor.currentPageId);
          editor.fit();
        }
        break;
      case 'Delete':
      case 'Backspace':
        deleteSelection();
        break;
      default:
        if (mod && e.key.toLowerCase() === 'd') duplicateSelection();
        else if (mod && e.key.toLowerCase() === 'a') {
          editor.selectedPageIds = [...navigable];
        } else handled = false;
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  // ---------- drag and drop ----------

  type Drag = { kind: 'pages'; ids: PageId[] } | { kind: 'chapter'; chapterId: ChapterId };
  type Drop =
    | { kind: 'pages'; target: MoveTarget; pageId?: PageId; after?: boolean; into?: ChapterId }
    | { kind: 'chapter'; slot: number };

  let drag = $state.raw<Drag | null>(null);
  let drop = $state.raw<Drop | null>(null);
  const dragging = $derived(new Set(drag?.kind === 'pages' ? drag.ids : []));

  const chapterLineY = $derived.by(() => {
    if (drop?.kind !== 'chapter') return null;
    const target = project.chapters[drop.slot];
    if (!target) return layout.total;
    const i = layout.rows.findIndex((r) => r.kind === 'chapter' && r.chapterId === target.id);
    return layout.offsets[i] ?? null;
  });

  function dragImage(text: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'sorter-drag-image';
    el.textContent = text;
    document.body.append(el);
    setTimeout(() => el.remove());
    return el;
  }

  function startPageDrag(e: DragEvent, id: PageId) {
    if (!selected.has(id)) editor.openPage(id);
    const ids = selection();
    drag = { kind: 'pages', ids };
    if (!e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ids.join(','));
    if (ids.length > 1) e.dataTransfer.setDragImage(dragImage(`${ids.length} pages`), 12, 12);
  }

  function startChapterDrag(e: DragEvent, chapterId: ChapterId) {
    if ((e.target as HTMLElement).closest('input')) {
      e.preventDefault();
      return;
    }
    drag = { kind: 'chapter', chapterId };
    if (!e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', chapterId);
  }

  function autoScroll(e: DragEvent) {
    if (!scroller) return;
    const r = scroller.getBoundingClientRect();
    const edge = 48;
    if (e.clientY < r.top + edge) scroller.scrollTop -= Math.ceil((r.top + edge - e.clientY) / 4);
    else if (e.clientY > r.bottom - edge)
      scroller.scrollTop += Math.ceil((e.clientY - (r.bottom - edge)) / 4);
  }

  function ondragover(e: DragEvent) {
    if (!drag) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    autoScroll(e);
    const el = e.target as HTMLElement;
    const pageEl = el.closest<HTMLElement>('[data-page-id]');
    const headEl = el.closest<HTMLElement>('[data-chapter-id]');

    if (drag.kind === 'pages') {
      if (pageEl) {
        const id = pageEl.dataset.pageId as PageId;
        const chapter = getChapterOfPage(project, id);
        if (!chapter) return;
        const r = pageEl.getBoundingClientRect();
        const after = view === 'grid' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
        const i = chapter.pageIds.indexOf(id);
        drop = {
          kind: 'pages',
          target: { chapterId: chapter.id, index: after ? i + 1 : i },
          pageId: id,
          after,
        };
      } else if (headEl) {
        const chapter = project.chapters.find((c) => c.id === headEl.dataset.chapterId);
        if (!chapter) return;
        const index = chapter.collapsed ? chapter.pageIds.length : 0;
        drop = { kind: 'pages', target: { chapterId: chapter.id, index }, into: chapter.id };
      } else {
        const last = project.chapters.at(-1);
        if (last)
          drop = { kind: 'pages', target: { chapterId: last.id, index: last.pageIds.length }, into: last.id };
      }
      return;
    }

    const host = pageEl ?? headEl;
    if (!host) {
      drop = { kind: 'chapter', slot: project.chapters.length };
      return;
    }
    const chapterId =
      headEl?.dataset.chapterId ?? getChapterOfPage(project, pageEl!.dataset.pageId as PageId)?.id;
    const ci = project.chapters.findIndex((c) => c.id === chapterId);
    if (ci < 0) return;
    const r = host.getBoundingClientRect();
    const before = !!headEl && !pageEl && e.clientY < r.top + r.height / 2;
    drop = { kind: 'chapter', slot: before ? ci : ci + 1 };
  }

  function ondragleave(e: DragEvent) {
    if (!scroller?.contains(e.relatedTarget as Node | null)) drop = null;
  }

  function ondrop(e: DragEvent) {
    e.preventDefault();
    const d = drag;
    const target = drop;
    drag = null;
    drop = null;
    if (!d || !target) return;
    if (d.kind === 'pages' && target.kind === 'pages') {
      if (!isNoopMove(project, d.ids, target.target))
        doc.run(movePages, { pageIds: d.ids, ...target.target });
    } else if (d.kind === 'chapter' && target.kind === 'chapter') {
      const from = project.chapters.findIndex((c) => c.id === d.chapterId);
      const toIndex = chapterDropIndex(from, target.slot, false);
      if (from >= 0 && toIndex !== from) doc.run(reorderChapter, { chapterId: d.chapterId, toIndex });
    }
  }

  function ondragend() {
    drag = null;
    drop = null;
  }

  /** Pages whose lettering goes over the word limits. */
  const wordy = $derived(wordWarnings(project));
  function wordTip(id: PageId): string {
    const w = wordy.get(id);
    if (!w) return '';
    const parts = [];
    if (w.overPage) parts.push(tr('{0} words on the page', w.total));
    if (w.overBalloons.length)
      parts.push(
        tr('{0} balloon{1} over the limit', w.overBalloons.length, w.overBalloons.length === 1 ? '' : 's'),
      );
    return parts.join(', ');
  }

  const weights = getWeightContext();
  /** The page's data plus its share of the images it shows. */
  function pageWeight(id: PageId): string {
    const w = weights.pages.get(id);
    return w ? formatBytes(w.total) : '';
  }
  function pageWeightTitle(id: PageId): string {
    const w = weights.pages.get(id);
    return w
      ? tr(
          '{0} of page data + {1} of images (shared images split between their pages)',
          formatBytes(w.json),
          formatBytes(w.images),
        )
      : '';
  }
</script>

<nav class="sorter" aria-label={tr('Pages')}>
  <header>
    <h2>{tr('Pages')}</h2>
    <div class="actions">
      <IconButton
        icon={view === 'grid' ? List : LayoutGrid}
        label={view === 'grid' ? tr('List view') : tr('Grid view')}
        size="sm"
        onclick={() => {
          editor.sorterView = view === 'grid' ? 'list' : 'grid';
          editor.persistLayout();
        }}
      />
      <IconButton icon={FolderPlus} label={tr('Add chapter')} size="sm" onclick={newChapter} />
      <IconButton
        icon={Plus}
        label={tr('Add page after selection')}
        size="sm"
        onclick={addPageAfterSelection}
      />
    </div>
  </header>

  <div
    bind:this={scroller}
    bind:clientHeight={viewport}
    bind:clientWidth={width}
    class="scroll"
    role="tree"
    aria-label={tr('Page list')}
    aria-multiselectable="true"
    aria-activedescendant={editor.currentPageId ? `${uid}-${editor.currentPageId}` : undefined}
    tabindex="0"
    onscroll={() => (scrollTop = scroller?.scrollTop ?? 0)}
    {onkeydown}
    {ondragover}
    {ondragleave}
    {ondrop}
  >
    <div class="spacer" style:height="{layout.total + 24}px">
      {#each visible as { row, top } (row.key)}
        {#if row.kind === 'chapter'}
          {@const chapter = project.chapters[row.chapterIndex]!}
          <div
            class="row chapter"
            class:drop-into={drop?.kind === 'pages' && drop.into === chapter.id}
            class:dragging={drag?.kind === 'chapter' && drag.chapterId === chapter.id}
            style:top="{top}px"
            style:height="{row.height}px"
            data-chapter-id={chapter.id}
            draggable="true"
            role="treeitem"
            aria-level={1}
            aria-selected="false"
            aria-expanded={!chapter.collapsed}
            aria-label={chapter.title || tr('Untitled chapter')}
            tabindex="-1"
            ondragstart={(e) => startChapterDrag(e, chapter.id)}
            {ondragend}
            oncontextmenu={(e) => {
              e.preventDefault();
              openChapterMenu(e.clientX, e.clientY, chapter.id);
            }}
          >
            <button
              type="button"
              class="chev"
              class:open={!chapter.collapsed}
              aria-expanded={!chapter.collapsed}
              aria-label="{chapter.collapsed ? tr('Expand') : tr('Collapse')} {chapter.title}"
              onclick={() => toggleChapter(chapter.id, !chapter.collapsed)}
            >
              <ChevronRight size={13} aria-hidden="true" />
            </button>
            <span class="dot" style:background={chapter.color}></span>
            {#if renaming === chapter.id}
              <input
                class="rename"
                aria-label={tr('Chapter title')}
                value={chapter.title}
                use:focusSelect
                onblur={(e) => commitRename(chapter.id, e.currentTarget.value)}
                onkeydown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') commitRename(chapter.id, e.currentTarget.value);
                  else if (e.key === 'Escape') renaming = null;
                }}
              />
            {:else}
              <button
                type="button"
                class="chapter-title"
                use:tooltip={{ text: tr('Double-click to rename'), shortcut: 'F2' }}
                ondblclick={() => (renaming = chapter.id)}
                onkeydown={(e) => {
                  if (e.key === 'F2' || e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    renaming = chapter.id;
                  }
                }}
              >
                {chapter.title || tr('Untitled chapter')}
              </button>
            {/if}
            <span class="count" aria-label={pagesText(chapter.pageIds.length)}>
              {chapter.pageIds.length}
            </span>
            <IconButton
              icon={MoreHorizontal}
              label={tr('Actions for {0}', chapter.title)}
              size="sm"
              class="more"
              onclick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openChapterMenu(r.left, r.bottom + 4, chapter.id);
              }}
            />
          </div>
        {:else}
          {@const ci = chapterIndex.get(row.chapterId) ?? 0}
          <div class="row pages {view}" style:top="{top}px" style:height="{row.height}px">
            {#each row.pageIds as pageId, j (pageId)}
              {@const page = project.pages[pageId]}
              {@const n = numbers.get(pageId) ?? 0}
              {#if page}
                <!-- Keyboard input goes to the tree (aria-activedescendant pattern). -->
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <div
                  id="{uid}-{pageId}"
                  class="page"
                  class:current={editor.currentPageId === pageId}
                  class:selected={selected.has(pageId)}
                  class:dragging={dragging.has(pageId)}
                  class:drop-before={drop?.kind === 'pages' && drop.pageId === pageId && !drop.after}
                  class:drop-after={drop?.kind === 'pages' && drop.pageId === pageId && drop.after}
                  role="treeitem"
                  aria-level={2}
                  aria-describedby={view === 'list' ? `${uid}-${pageId}-info` : undefined}
                  aria-selected={selected.has(pageId)}
                  aria-label={tr('Page {0}{1}', n, page.title ? `, ${page.title}` : '')}
                  tabindex="-1"
                  data-page-id={pageId}
                  draggable="true"
                  onclick={(e) => clickPage(e, pageId)}
                  ondblclick={() => editor.fit()}
                  ondragstart={(e) => startPageDrag(e, pageId)}
                  {ondragend}
                  oncontextmenu={(e) => openPageMenu(e, pageId)}
                  style:--status="var(--color-status-{page.status})"
                  style:--chapter={project.chapters[ci]?.color}
                >
                  {#if view === 'list'}
                    <span class="num" aria-hidden="true">
                      <strong>{n}</strong>
                      <small>{ci + 1}.{row.startIndex + j + 1}</small>
                    </span>
                    <span
                      class="thumb"
                      aria-hidden="true"
                      style:width="{LIST_THUMB_W}px"
                      style:height="{listThumbH}px"
                    >
                      <PageThumbnail {page} {settings} />
                    </span>
                    <span class="meta">
                      <span class="title">{page.title || tr('Page {0}', n)}</span>
                      <span class="info" id="{uid}-{pageId}-info" aria-hidden="true">
                        <span class="badge">{tx(`${STATUS_LABELS[page.status]}||status`).toLowerCase()}</span>
                        <span class="weight" title={pageWeightTitle(pageId)}>{pageWeight(pageId)}</span>
                        {#if wordy.has(pageId)}
                          <span class="words" title={tr('Too many words: {0}', wordTip(pageId))}>
                            {wordy.get(pageId)!.total}w
                          </span>
                        {/if}
                      </span>
                    </span>
                  {:else}
                    <span
                      class="thumb"
                      aria-hidden="true"
                      style:width="{gridThumbW}px"
                      style:height="{gridThumbH}px"
                    >
                      <PageThumbnail {page} {settings} />
                    </span>
                    <span class="caption">
                      <strong>{n}</strong>
                      <span class="status-dot" title={tx(`${STATUS_LABELS[page.status]}||status`)}></span>
                      <span class="title">{page.title || `${ci + 1}.${row.startIndex + j + 1}`}</span>
                      {#if wordy.has(pageId)}
                        <span
                          class="words"
                          title={wordTip(pageId)}
                          aria-label={tr('Too many words: {0}', wordTip(pageId))}
                        >
                          !
                        </span>
                      {/if}
                    </span>
                  {/if}
                </div>
              {/if}
            {/each}
          </div>
        {/if}
      {/each}
      {#if chapterLineY !== null}
        <div class="chapter-line" style:top="{chapterLineY}px"></div>
      {/if}
    </div>
  </div>

  <footer>
    <span>{pagesText(ordered.length)}</span>
    {#if editor.selectedPageIds.length > 1}
      <span class="sel">{tr('{0} selected', editor.selectedPageIds.length)}</span>
    {/if}
  </footer>
</nav>

<ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} items={menu.items} label={menu.label} />

<style>
  .sorter {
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
    overflow-y: auto;
    overflow-x: hidden;
    padding-top: var(--space-2);
  }
  .scroll:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -2px;
  }
  .spacer {
    position: relative;
  }
  .row {
    position: absolute;
    left: 0;
    right: 0;
  }

  /* Chapter header */
  .chapter {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-3) 0 var(--space-2);
    font-size: var(--text-md);
    font-weight: var(--weight-semibold);
    cursor: grab;
  }
  .chapter:hover {
    background: var(--color-surface-2);
  }
  .chapter.drop-into {
    background: var(--color-accent-soft);
    box-shadow: inset 0 0 0 1px var(--color-accent);
  }
  .chev {
    display: inline-grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  .chev :global(svg) {
    transition: transform var(--duration-normal) var(--ease-out);
  }
  .chev.open :global(svg) {
    transform: rotate(90deg);
  }
  .chev:hover {
    color: var(--color-text);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
  }
  .chapter-title {
    flex: 1;
    min-width: 0;
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    font: inherit;
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: inherit;
  }
  .rename {
    flex: 1;
    min-width: 0;
    height: 24px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    font: inherit;
  }
  .count {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--color-text-subtle);
  }
  .chapter :global(.more) {
    opacity: 0;
  }
  .chapter:hover :global(.more),
  .chapter :global(.more:focus-visible) {
    opacity: 1;
  }

  /* Pages */
  .pages.list .page {
    display: grid;
    grid-template-columns: 26px auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-4);
    height: 100%;
    padding: 0 var(--space-4) 0 var(--space-3);
  }
  .pages.grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
    padding: 0 var(--space-3);
  }
  .pages.grid .page {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3) var(--space-2);
    border-radius: var(--radius-md);
    min-width: 0;
  }
  .page {
    position: relative;
    cursor: pointer;
  }
  .page:hover {
    background: var(--color-surface-2);
  }
  .page.selected {
    background: var(--color-accent-soft);
  }
  .page.dragging {
    opacity: 0.4;
  }
  .num {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }
  .num strong {
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
  }
  .num small {
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
  }
  .thumb {
    display: block;
    flex: none;
    border-radius: 2px;
    overflow: hidden;
    box-shadow:
      0 0 0 1px var(--color-border),
      var(--shadow-sm);
  }
  .page.current .thumb {
    box-shadow:
      0 0 0 2px var(--color-accent),
      var(--shadow-sm);
  }
  .page.selected:not(.current) .thumb {
    box-shadow:
      0 0 0 2px var(--color-focus),
      var(--shadow-sm);
  }
  .meta {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-muted);
  }
  .page.current .title {
    color: var(--color-text);
    font-weight: var(--weight-medium);
  }
  .info {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
  }
  .words {
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--color-warning);
    color: var(--color-text-on-accent);
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    line-height: 1.4;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--color-text-muted);
    font-weight: var(--weight-medium);
    text-transform: capitalize;
  }
  .badge::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status);
  }
  .caption {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-width: 0;
    font-size: var(--text-xs);
  }
  .caption strong {
    font-variant-numeric: tabular-nums;
    color: var(--color-text-muted);
  }
  .status-dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: var(--status);
  }

  /* Drop indicators */
  .page.drop-before::before,
  .page.drop-after::after {
    content: '';
    position: absolute;
    z-index: 1;
    background: var(--color-accent);
    border-radius: var(--radius-full);
    pointer-events: none;
  }
  .pages.list .page.drop-before::before,
  .pages.list .page.drop-after::after {
    left: var(--space-3);
    right: var(--space-3);
    height: 2px;
  }
  .pages.list .page.drop-before::before {
    top: -1px;
  }
  .pages.list .page.drop-after::after {
    bottom: -1px;
  }
  .pages.grid .page.drop-before::before,
  .pages.grid .page.drop-after::after {
    top: var(--space-2);
    bottom: var(--space-2);
    width: 2px;
  }
  .pages.grid .page.drop-before::before {
    left: calc(-1 * var(--space-2));
  }
  .pages.grid .page.drop-after::after {
    right: calc(-1 * var(--space-2));
  }
  .chapter-line {
    position: absolute;
    left: var(--space-2);
    right: var(--space-2);
    height: 2px;
    margin-top: -1px;
    background: var(--color-accent);
    border-radius: var(--radius-full);
    pointer-events: none;
  }

  footer {
    display: flex;
    justify-content: space-between;
    padding: var(--space-2) var(--space-6);
    border-top: 1px solid var(--color-border);
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
  }
  .sel {
    color: var(--color-accent);
    font-weight: var(--weight-medium);
  }

  :global(.sorter-drag-image) {
    position: fixed;
    top: -100px;
    left: -100px;
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-full);
    background: var(--color-accent);
    color: var(--color-text-on-accent);
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
</style>
