<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { pagesText } from '../lib/format';
  import type { LucideIcon } from '@lucide/svelte';
  import FileText from '@lucide/svelte/icons/file-text';
  import Folder from '@lucide/svelte/icons/folder';
  import Image from '@lucide/svelte/icons/image';
  import LayoutTemplate from '@lucide/svelte/icons/layout-template';
  import Search from '@lucide/svelte/icons/search';
  import { addElements, applyLayoutTemplate, setPanelImage } from '@core/commands';
  import { FLOATING_IMAGE_SHARE, floatingImageSize } from '@core/geometry';
  import { builtinTemplates, layoutHasContent } from '@core/layout';
  import {
    createImageElement,
    createImageFill,
    orderedPageIds,
    type AssetId,
    type LayoutGraph,
    type LayoutTemplate as Template,
  } from '@core/model';
  import { fuzzyRank, parsePageQuery } from '@core/search';
  import { Kbd, toasts } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { keymap } from '../stores/keymap.svelte';
  import { getSessionContext } from '../stores/session.svelte';
  import { getTemplateLibrary } from '../stores/templates.svelte';
  import { buildActions } from '../editor/actionRegistry';
  import { getElementActionsContext } from '../editor/elementActions';
  import { pushRecent, recentActions } from './recent';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const actions = getElementActionsContext();
  const session = getSessionContext();
  const library = getTemplateLibrary();

  interface Item {
    key: string;
    label: string;
    /** Searched along with the label, not shown. */
    keywords?: string;
    detail?: string;
    group: string;
    icon?: LucideIcon;
    shortcut?: string;
    run: () => void;
  }

  let dialog: HTMLDialogElement | undefined = $state();
  let input: HTMLInputElement | undefined = $state();
  let query = $state('');
  let active = $state(0);
  let recent = $state<string[]>([]);

  $effect(() => {
    if (!dialog) return;
    if (editor.paletteOpen && !dialog.open) {
      query = '';
      active = 0;
      recent = recentActions();
      void library.load();
      dialog.showModal();
      input?.focus();
    } else if (!editor.paletteOpen && dialog.open) dialog.close();
  });

  const actionItems = $derived.by((): Item[] =>
    buildActions({ doc, editor, actions, session })
      .filter((a) => a.enabled)
      .map((a) => ({
        key: `action:${a.id}`,
        label: tx(a.label),
        // The English name keeps working as a search term.
        keywords: `${a.keywords ?? ''} ${a.label}`,
        group: a.group,
        icon: a.icon,
        shortcut: keymap.label(a.id),
        run: () => {
          pushRecent(a.id);
          a.run();
        },
      })),
  );

  const pageItems = $derived.by((): Item[] => {
    const project = doc.project;
    const chapterOf = new Map(project.chapters.flatMap((c) => c.pageIds.map((id) => [id, c.title] as const)));
    return orderedPageIds(project).map((id, i) => {
      const title = project.pages[id]?.title;
      return {
        key: `page:${id}`,
        label: `${tr('Page {0}', i + 1)}${title ? ` · ${title}` : ''}`,
        keywords: 'go to open',
        detail: chapterOf.get(id),
        group: 'Pages',
        icon: FileText,
        run: () => {
          editor.view = 'canvas';
          editor.openPage(id);
        },
      };
    });
  });

  const chapterItems = $derived.by((): Item[] =>
    doc.project.chapters
      .filter((c) => c.pageIds.length)
      .map((c) => ({
        key: `chapter:${c.id}`,
        label: tr('Chapter: {0}', c.title),
        keywords: 'go to open',
        detail: pagesText(c.pageIds.length),
        group: 'Chapters',
        icon: Folder,
        run: () => {
          editor.view = 'canvas';
          editor.openPage(c.pageIds[0]!);
        },
      })),
  );

  function applyTemplate(t: Template) {
    const pageId = editor.currentPageId;
    const page = pageId ? doc.project.pages[pageId] : undefined;
    if (!page) return;
    const replacing = layoutHasContent(page.layout);
    doc.run(applyLayoutTemplate, {
      pageIds: [page.id],
      layout: $state.snapshot(t.layout) as LayoutGraph,
      name: t.name,
    });
    editor.selectLayout({ panels: [], edges: [] });
    if (replacing) toasts.show(`Applied “${t.name}”`, { action: { label: 'Undo', run: () => doc.undo() } });
  }

  const templateItems = $derived.by((): Item[] => {
    if (editor.view !== 'canvas' || !editor.currentPageId) return [];
    const all = [...doc.project.templates, ...library.library, ...builtinTemplates()];
    return all
      .filter((t, i) => all.findIndex((x) => x.id === t.id) === i)
      .map((t) => ({
        key: `template:${t.id}`,
        label: tr('Apply template: {0}', tx(t.name)),
        keywords: `layout ${t.name}`,
        detail: tx(t.category),
        group: 'Templates',
        icon: LayoutTemplate,
        run: () => applyTemplate(t),
      }));
  });

  function placeAsset(assetId: AssetId) {
    const pageId = editor.currentPageId;
    const asset = doc.project.assets[assetId];
    if (!pageId || !asset) return;
    const panelId = editor.selectedPanelIds[0];
    if (panelId) {
      doc.run(setPanelImage, { pageId, panelId, image: createImageFill(assetId) });
      return;
    }
    const s = doc.project.settings;
    const size = floatingImageSize(asset, s.dpi, {
      width: s.width * FLOATING_IMAGE_SHARE,
      height: s.height * FLOATING_IMAGE_SHARE,
    });
    const element = createImageElement(
      { x: (s.width - size.width) / 2, y: (s.height - size.height) / 2, ...size },
      asset,
    );
    const result = doc.run(addElements, { pageId, elements: [element] });
    if (result) editor.selectElements(result.ids);
  }

  const assetItems = $derived.by((): Item[] => {
    if (editor.view !== 'canvas' || !editor.currentPageId) return [];
    const intoPanel = editor.selectedPanelIds.length > 0;
    return Object.values(doc.project.assets).map((a) => ({
      key: `asset:${a.id}`,
      label: `${intoPanel ? tr('Fill panel with') : tr('Place image')}: ${a.name}`,
      keywords: 'asset picture insert',
      detail: `${a.width} × ${a.height}`,
      group: 'Images',
      icon: Image,
      run: () => placeAsset(a.id),
    }));
  });

  const results = $derived.by((): { item: Item; indices: number[] }[] => {
    const q = query.trim();
    if (!q) {
      const byKey = new Map(actionItems.map((i) => [i.key, i]));
      const recents = recent
        .map((id) => byKey.get(`action:${id}`))
        .filter((i): i is Item => !!i)
        .map((i) => ({ ...i, group: 'Recent' }));
      const shown = new Set(recents.map((i) => i.key));
      return [...recents, ...actionItems.filter((i) => !shown.has(i.key))].map((item) => ({
        item,
        indices: [],
      }));
    }
    const out: { item: Item; indices: number[] }[] = [];
    const n = parsePageQuery(q);
    const pageHit = n !== null ? pageItems[n - 1] : undefined;
    if (pageHit) out.push({ item: { ...pageHit, group: 'Go to' }, indices: [] });
    const all = [...actionItems, ...pageItems, ...chapterItems, ...templateItems, ...assetItems];
    const rank = (key: string) => {
      const i = recent.indexOf(key.replace('action:', ''));
      return key.startsWith('action:') && i !== -1 ? 12 - i : 0;
    };
    for (const { item, match } of fuzzyRank(
      all,
      q,
      (i) => `${i.label} ${i.keywords ?? ''}`,
      (i) => rank(i.key),
    )) {
      if (item.key === pageHit?.key) continue;
      out.push({ item, indices: match.indices.filter((x) => x < item.label.length) });
      if (out.length >= 60) break;
    }
    return out;
  });

  $effect(() => {
    void query;
    active = 0;
  });

  function close() {
    editor.paletteOpen = false;
  }

  function choose(i: number) {
    const hit = results[i];
    if (!hit) return;
    close();
    // Run after the dialog closes so focus and dialogs opened by the action behave.
    queueMicrotask(() => hit.item.run());
  }

  let list: HTMLElement | undefined = $state();
  function move(delta: number) {
    if (!results.length) return;
    active = (active + delta + results.length) % results.length;
    queueMicrotask(() =>
      list?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' }),
    );
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') move(1);
    else if (e.key === 'ArrowUp') move(-1);
    else if (e.key === 'PageDown') move(8);
    else if (e.key === 'PageUp') move(-8);
    else if (e.key === 'Enter') choose(active);
    else return;
    e.preventDefault();
  }

  /** Label split into plain and matched runs for highlighting. */
  function segments(label: string, indices: number[]): { text: string; hit: boolean }[] {
    if (!indices.length) return [{ text: label, hit: false }];
    const set = new Set(indices);
    const out: { text: string; hit: boolean }[] = [];
    for (let i = 0; i < label.length; i++) {
      const hit = set.has(i);
      const last = out.at(-1);
      if (last && last.hit === hit) last.text += label[i];
      else out.push({ text: label[i]!, hit });
    }
    return out;
  }
</script>

<dialog
  bind:this={dialog}
  class="palette"
  aria-label={tr('Command palette')}
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
  onclick={(e) => {
    if (e.target === dialog) close();
  }}
>
  {#if editor.paletteOpen}
    <div class="box">
      <label class="search">
        <Search size={16} aria-hidden="true" />
        <span class="visually-hidden">{tr('Search actions, pages, templates and images')}</span>
        <input
          bind:this={input}
          bind:value={query}
          {onkeydown}
          placeholder={tr('Type a command, a page number, a template or an image…')}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={results.length ? `palette-${active}` : undefined}
          aria-autocomplete="list"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <ul id="palette-list" class="list" role="listbox" aria-label={tr('Results')} bind:this={list}>
        {#each results as { item, indices }, i (item.key + item.group)}
          {#if i === 0 || results[i - 1]!.item.group !== item.group}
            <li class="group" role="presentation">{tx(item.group)}</li>
          {/if}
          <li
            id="palette-{i}"
            role="option"
            aria-selected={i === active}
            class:active={i === active}
            data-index={i}
            onpointermove={() => (active = i)}
            onclick={() => choose(i)}
            onkeydown={() => {}}
          >
            {#if item.icon}<item.icon size={15} aria-hidden="true" />{:else}<span class="icon"></span>{/if}
            <span class="label">
              {#each segments(item.label, indices) as seg, s (s)}
                {#if seg.hit}<mark>{seg.text}</mark>{:else}{seg.text}{/if}
              {/each}
            </span>
            {#if item.detail}<span class="detail">{item.detail}</span>{/if}
            {#if item.shortcut}<Kbd>{item.shortcut}</Kbd>{/if}
          </li>
        {:else}
          <li class="empty" role="presentation">{tr('Nothing matches “{0}”.', query)}</li>
        {/each}
      </ul>
      <footer>
        <span><Kbd>↑</Kbd><Kbd>↓</Kbd> {tr('move')}</span>
        <span><Kbd>Enter</Kbd> {tr('run')}</span>
        <span><Kbd>Esc</Kbd> {tr('close')}</span>
        <span class="spacer"></span>
        <span>{tr('Type a number to go to a page')}</span>
      </footer>
    </div>
  {/if}
</dialog>

<style>
  .palette {
    width: min(620px, calc(100vw - 32px));
    max-height: none;
    margin: 12vh auto auto;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg);
  }
  .palette::backdrop {
    background: var(--color-overlay);
  }
  .box {
    display: flex;
    flex-direction: column;
    max-height: 70vh;
  }
  .search {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-6);
    border-bottom: 1px solid var(--color-border);
    color: var(--color-text-muted);
  }
  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-lg);
  }
  .list {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: var(--space-3);
    overflow-y: auto;
    list-style: none;
  }
  .group {
    padding: var(--space-4) var(--space-4) var(--space-2);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-muted);
  }
  [role='option'] {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    cursor: pointer;
  }
  [role='option'].active {
    background: var(--color-surface-3);
  }
  .icon {
    width: 15px;
    flex: none;
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  mark {
    background: none;
    color: var(--color-accent);
    font-weight: 600;
  }
  .detail {
    flex: none;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .empty {
    padding: var(--space-8);
    text-align: center;
    color: var(--color-text-muted);
  }
  footer {
    display: flex;
    gap: var(--space-6);
    padding: var(--space-4) var(--space-6);
    border-top: 1px solid var(--color-border);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  footer span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .spacer {
    flex: 1;
  }
</style>
