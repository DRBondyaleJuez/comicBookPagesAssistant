<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import X from '@lucide/svelte/icons/x';
  import Star from '@lucide/svelte/icons/star';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Save from '@lucide/svelte/icons/save';
  import { addTemplate, applyLayoutTemplate, removeTemplate } from '@core/commands';
  import {
    builtinTemplates,
    computeLayout,
    instantiateLayout,
    isBuiltinTemplate,
    layoutHasContent,
    normalizeLayout,
    polygonPath,
  } from '@core/layout';
  import { liveArea, newId, type LayoutGraph, type LayoutTemplate } from '@core/model';
  import { Button, IconButton, Modal, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getTemplateLibrary } from '../stores/templates.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const library = getTemplateLibrary();
  void library.load();

  type Category = 'all' | 'favorites' | LayoutTemplate['category'];
  const CATEGORIES: { id: Category; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'grid', label: 'Grid' },
    { id: 'action', label: 'Action' },
    { id: 'manga', label: 'Manga' },
    { id: 'splash', label: 'Splash' },
    { id: 'mine', label: 'Mine' },
  ];

  let category = $state<Category>('all');
  let query = $state('');

  const settings = $derived(doc.project.settings);
  const live = $derived(liveArea(settings));
  const projectTemplates = $derived(doc.project.templates);
  /** Project templates first, then the user's library (each listed once). */
  const mine = $derived([
    ...projectTemplates,
    ...library.library.filter((t) => !projectTemplates.some((p) => p.id === t.id)),
  ]);
  const all = $derived([...builtinTemplates(), ...mine]);
  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return all.filter(
      (t) =>
        (category === 'all' ||
          (category === 'favorites' ? library.isFavorite(t.id) : t.category === category)) &&
        (!q ||
          t.name.toLowerCase().includes(q) ||
          tx(t.name).toLowerCase().includes(q) ||
          t.category.includes(q)),
    );
  });

  /** Several pages selected in the sorter: apply to all of them. */
  const targets = $derived(
    editor.selectedPageIds.length > 1
      ? editor.selectedPageIds
      : editor.currentPageId
        ? [editor.currentPageId]
        : [],
  );

  // Thumbnails are laid out at the page's proportions; cached per template and page size.
  const thumbs = new WeakMap<LayoutGraph, { key: string; paths: string[] }>();
  function thumbnail(t: LayoutTemplate): string[] {
    const rect = { x: 0, y: 0, width: live.width, height: live.height };
    const key = `${rect.width}x${rect.height}`;
    const hit = thumbs.get(t.layout);
    if (hit?.key === key) return hit.paths;
    const placed = instantiateLayout($state.snapshot(t.layout) as LayoutGraph, rect, settings.defaultGutter);
    const paths = computeLayout(placed, rect).panels.map((p) => polygonPath(p.polygon));
    thumbs.set(t.layout, { key, paths });
    return paths;
  }

  let confirming = $state<LayoutTemplate | null>(null);
  function choose(t: LayoutTemplate) {
    if (!targets.length) return;
    const replacing = targets.some((id) => {
      const page = doc.project.pages[id];
      return page && layoutHasContent(page.layout);
    });
    if (replacing) confirming = t;
    else apply(t);
  }
  function apply(t: LayoutTemplate) {
    confirming = null;
    doc.run(applyLayoutTemplate, {
      pageIds: [...targets],
      layout: $state.snapshot(t.layout) as LayoutGraph,
      name: t.name,
    });
    editor.selectLayout({ panels: [], edges: [] });
  }

  let saving = $state(false);
  let saveName = $state('');
  let toLibrary = $state(true);
  function openSave() {
    saveName = `My layout ${mine.length + 1}`;
    saving = true;
  }
  function save() {
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    const name = saveName.trim();
    if (!page || !name) return;
    const template: LayoutTemplate = {
      id: newId('template'),
      name,
      category: 'mine',
      layout: normalizeLayout(page.layout, live),
    };
    doc.run(addTemplate, { template });
    if (!doc.project.templates.some((t) => t.id === template.id)) return;
    if (toLibrary) library.add(template);
    saving = false;
    category = 'mine';
  }

  function remove(t: LayoutTemplate) {
    if (projectTemplates.some((p) => p.id === t.id)) doc.run(removeTemplate, { id: t.id });
    if (library.library.some((p) => p.id === t.id)) library.remove(t.id);
  }
</script>

<aside class="drawer" aria-label={tr('Layout templates')}>
  <header>
    <h2>{tr('Layout templates')}</h2>
    <IconButton
      icon={X}
      label={tr('Close templates')}
      size="sm"
      onclick={() => (editor.templatesOpen = false)}
    />
  </header>
  <input
    class="search"
    type="search"
    placeholder={tr('Search templates')}
    aria-label={tr('Search templates')}
    bind:value={query}
  />
  <div class="chips" role="group" aria-label={tr('Template categories')}>
    {#each CATEGORIES as c (c.id)}
      <button type="button" class="chip" aria-pressed={category === c.id} onclick={() => (category = c.id)}>
        {tx(c.label)}
      </button>
    {/each}
  </div>
  <p class="target" role="status">
    {targets.length > 1
      ? tr('Applies to {0} selected pages', targets.length)
      : tr('Applies to the current page')}
  </p>

  <ul class="grid">
    {#each visible as t (t.id)}
      <li class="card">
        <button type="button" class="pick" onclick={() => choose(t)} aria-label={tr('Apply {0}', tx(t.name))}>
          <svg viewBox="-2 -2 {live.width + 4} {live.height + 4}" aria-hidden="true">
            {#each thumbnail(t) as d, i (i)}
              <path {d} />
            {/each}
          </svg>
          <span class="name">{tx(t.name)}</span>
        </button>
        <div class="actions">
          <IconButton
            icon={Star}
            size="sm"
            label={library.isFavorite(t.id)
              ? tr('Unfavorite {0}', tx(t.name))
              : tr('Favorite {0}', tx(t.name))}
            active={library.isFavorite(t.id)}
            onclick={() => library.toggleFavorite(t.id)}
          />
          {#if !isBuiltinTemplate(t.id)}
            <IconButton icon={Trash2} size="sm" label={tr('Delete {0}', t.name)} onclick={() => remove(t)} />
          {/if}
        </div>
      </li>
    {:else}
      <li class="empty">
        {category === 'mine'
          ? tr('Save a page layout to see it here.')
          : category === 'favorites'
            ? tr('Star templates to keep them here.')
            : tr('No templates match.')}
      </li>
    {/each}
  </ul>

  <footer>
    <Button icon={Save} size="sm" onclick={openSave} disabled={!editor.currentPageId}>
      {tr('Save current layout as template')}
    </Button>
  </footer>
</aside>

<Modal open={confirming !== null} title={tr('Replace page layout?')} onclose={() => (confirming = null)}>
  <p class="copy">
    {tr(
      '{0} already {1} a layout. Panel images and notes move to the new panels in reading order; panels beyond the new count lose theirs. You can undo this.',
      targets.length > 1 ? tr('{0} pages', targets.length) : tr('This page'),
      targets.length > 1 ? tr('have') : tr('has'),
    )}
  </p>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (confirming = null)}>{tr('Cancel')}</Button>
    <Button variant="primary" onclick={() => confirming && apply(confirming)}>{tr('Replace layout')}</Button>
  {/snippet}
</Modal>

<Modal bind:open={saving} title={tr('Save layout as template')}>
  <div class="form">
    <label class="field">
      <span>{tr('Name')}</span>
      <input bind:value={saveName} maxlength="80" onkeydown={(e) => e.key === 'Enter' && save()} />
    </label>
    <Toggle label={tr('Also add to my library (all projects)')} bind:checked={toLibrary} />
  </div>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (saving = false)}>{tr('Cancel')}</Button>
    <Button variant="primary" onclick={save} disabled={!saveName.trim()}>{tr('Save template')}</Button>
  {/snippet}
</Modal>

<style>
  .drawer {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: min(340px, 100%);
    padding: var(--space-5);
    background: var(--color-surface);
    border-right: 1px solid var(--color-border);
    box-shadow: var(--shadow-lg);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: var(--text-md);
    font-weight: 600;
  }
  .search,
  .field input {
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font-size: var(--text-md);
  }
  .search:focus,
  .field input:focus {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .chip {
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .chip[aria-pressed='true'] {
    border-color: var(--color-accent);
    background: var(--color-accent-soft);
    color: var(--color-text);
  }
  .target {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .grid {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
    align-content: start;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .card {
    position: relative;
  }
  .pick {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    cursor: pointer;
    text-align: left;
  }
  .pick:hover,
  .pick:focus-visible {
    border-color: var(--color-accent);
    outline: none;
  }
  svg {
    width: 100%;
    aspect-ratio: 2 / 3;
    background: var(--color-surface);
  }
  path {
    fill: var(--color-surface-2);
    stroke: var(--color-text);
    stroke-width: 1.2;
  }
  .name {
    font-size: var(--text-sm);
    line-height: 1.2;
  }
  .actions {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
    display: flex;
    gap: var(--space-1);
    opacity: 0;
    transition: opacity var(--duration-fast);
  }
  .card:hover .actions,
  .card:focus-within .actions,
  .actions:has(:global([aria-pressed='true'])) {
    opacity: 1;
  }
  .empty {
    grid-column: 1 / -1;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  footer {
    display: flex;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .copy {
    margin: 0;
    line-height: 1.5;
  }
</style>
