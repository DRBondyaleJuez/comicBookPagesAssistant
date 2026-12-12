<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { tick } from 'svelte';
  import X from '@lucide/svelte/icons/x';
  import Upload from '@lucide/svelte/icons/upload';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Replace from '@lucide/svelte/icons/replace';
  import Shrink from '@lucide/svelte/icons/shrink';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import ImageIcon from '@lucide/svelte/icons/image';
  import { assetUsage, downscaleSuggestion, dpiQuality, minEffectiveDpi, type AssetUse } from '@core/assets';
  import { removeAssets, renameAsset } from '@core/commands';
  import type { AssetId, AssetRef } from '@core/model';
  import { IMPORT_ACCEPT } from '@services/assets';
  import { Button, ContextMenu, IconButton, Modal, Select, type MenuItem } from '../components';
  import { formatBytes } from '../lib/format';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const manager = getAssetManager();

  type Filter = 'all' | 'unused' | 'transparent' | 'oversized';
  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'unused', label: 'Unused' },
    { id: 'transparent', label: 'Transparent' },
    { id: 'oversized', label: 'Oversized' },
  ];
  type Sort = 'newest' | 'name' | 'size' | 'usage';
  const SORTS: { value: Sort; label: string }[] = [
    { value: 'newest', label: 'Newest first' },
    { value: 'name', label: 'Name' },
    { value: 'size', label: 'File size' },
    { value: 'usage', label: 'Most used' },
  ];

  let filter = $state<Filter>('all');
  let sort = $state<Sort>('newest');
  let query = $state('');

  const settings = $derived(doc.project.settings);
  const usage = $derived(assetUsage(doc.project));
  interface Row {
    asset: AssetRef;
    uses: AssetUse[];
    dpi: number | null;
    shrink: ReturnType<typeof downscaleSuggestion>;
  }
  const rows = $derived<Row[]>(
    Object.values(doc.project.assets).map((asset) => {
      const uses = usage.get(asset.id) ?? [];
      return {
        asset,
        uses,
        dpi: minEffectiveDpi(asset, uses),
        shrink: downscaleSuggestion(asset, settings, uses),
      };
    }),
  );
  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter(
      (r) =>
        (!q || r.asset.name.toLowerCase().includes(q)) &&
        (filter === 'all' ||
          (filter === 'unused' && !r.uses.length) ||
          (filter === 'transparent' && r.asset.hasAlpha) ||
          (filter === 'oversized' && r.shrink !== null)),
    );
    const by: Record<Sort, (a: Row, b: Row) => number> = {
      newest: (a, b) => b.asset.createdAt.localeCompare(a.asset.createdAt),
      name: (a, b) => a.asset.name.localeCompare(b.asset.name, undefined, { numeric: true }),
      size: (a, b) => b.asset.bytes - a.asset.bytes,
      usage: (a, b) => b.uses.length - a.uses.length,
    };
    return list.sort(by[sort]);
  });
  const totalBytes = $derived(rows.reduce((n, r) => n + r.asset.bytes, 0));
  const unused = $derived(rows.filter((r) => !r.uses.length).map((r) => r.asset.id));
  const oversized = $derived(rows.filter((r) => r.shrink !== null));

  // Import and replace go through one hidden file input.
  let input: HTMLInputElement | undefined = $state();
  let replacing = $state<AssetId | null>(null);
  async function pick(replace: AssetId | null = null) {
    replacing = replace;
    if (!input) return;
    await tick();
    input.value = '';
    input.click();
  }
  async function onfiles() {
    const files = Array.from(input?.files ?? []);
    if (!files.length) return;
    if (replacing) await manager.replace(doc, replacing, files[0]!);
    else await manager.importFiles(doc, files);
    replacing = null;
  }

  // Card menu
  let menu = $state({ open: false, x: 0, y: 0, items: [] as MenuItem[] });
  function openMenu(e: MouseEvent, row: Row) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const items: MenuItem[] = [
      { label: 'Rename…', icon: Pencil, run: () => startRename(row.asset) },
      { label: 'Replace image…', icon: Replace, run: () => void pick(row.asset.id) },
    ];
    if (row.shrink) {
      const s = row.shrink;
      items.push({
        label: `Downscale to ${s.width} × ${s.height} px`,
        icon: Shrink,
        run: () => void manager.downscale(doc, [row.asset.id], usage),
      });
    }
    items.push(
      { kind: 'separator' },
      { label: 'Delete…', icon: Trash2, danger: true, run: () => (deleting = [row.asset.id]) },
    );
    menu = { open: true, x: r.left, y: r.bottom + 4, items };
  }

  // Rename
  let renaming = $state<AssetRef | null>(null);
  let newName = $state('');
  function startRename(asset: AssetRef) {
    renaming = asset;
    newName = asset.name;
  }
  function rename() {
    const name = newName.trim();
    if (renaming && name) doc.run(renameAsset, { id: renaming.id, name });
    renaming = null;
  }

  // Delete (single, or every unused asset)
  let deleting = $state<AssetId[] | null>(null);
  const deletingUses = $derived(
    deleting ? deleting.reduce((n, id) => n + (usage.get(id)?.length ?? 0), 0) : 0,
  );
  function remove() {
    if (deleting?.length) doc.run(removeAssets, { ids: deleting });
    deleting = null;
  }

  function dpiLabel(row: Row) {
    if (row.dpi === null) return tr('Not used');
    return tr('{0} DPI', Math.round(row.dpi));
  }

  function ondragstart(e: DragEvent, asset: AssetRef) {
    e.dataTransfer?.setData('application/x-cbpm-asset', asset.id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
  }
</script>

<aside class="drawer" aria-label={tr('Asset library')}>
  <header>
    <h2>{tr('Asset library')}</h2>
    <IconButton
      icon={X}
      label={tr('Close asset library')}
      size="sm"
      onclick={() => (editor.assetsOpen = false)}
    />
  </header>
  <Button icon={Upload} size="sm" onclick={() => void pick()}>{tr('Import images…')}</Button>
  <input
    bind:this={input}
    class="file"
    type="file"
    accept={IMPORT_ACCEPT}
    multiple={replacing === null}
    aria-label={tr('Image files')}
    onchange={onfiles}
  />
  <div class="row">
    <input
      class="search"
      type="search"
      placeholder={tr('Search images')}
      aria-label={tr('Search images')}
      bind:value={query}
    />
    <Select label={tr('Sort')} hideLabel width="130px" bind:value={sort} options={SORTS} />
  </div>
  <div class="chips" role="group" aria-label={tr('Filter images')}>
    {#each FILTERS as f (f.id)}
      <button type="button" class="chip" aria-pressed={filter === f.id} onclick={() => (filter = f.id)}>
        {tx(f.label)}
      </button>
    {/each}
  </div>
  <p class="summary" role="status">
    {rows.length === 1 ? tr('1 image') : tr('{0} images', rows.length)} · {formatBytes(totalBytes)}
  </p>

  <ul class="grid">
    {#each visible as row (row.asset.id)}
      {@const a = row.asset}
      {@const url = manager.thumbnailUrl(a.hash)}
      <li
        class="card"
        draggable="true"
        ondragstart={(e) => ondragstart(e, a)}
        ondragend={() => (editor.dropTarget = null)}
        aria-label={a.name}
      >
        <div class="thumb" class:alpha={a.hasAlpha} title={a.hasAlpha ? tr('Has transparency') : undefined}>
          {#if url}
            <img src={url} alt="" draggable="false" />
          {:else}
            <ImageIcon size={24} aria-hidden="true" />
          {/if}
        </div>
        <div class="info">
          <span class="name" title={a.name}>{a.name}</span>
          <span class="meta">{a.width} × {a.height} px · {formatBytes(a.bytes)}</span>
          <span class="meta">
            <span class="dpi {row.dpi === null ? '' : dpiQuality(row.dpi, settings)}">{dpiLabel(row)}</span>
            {#if row.uses.length}{tr('· Used {0}×', row.uses.length)}{/if}
            {#if row.shrink}<span class="badge">{tr('Oversized')}</span>{/if}
          </span>
        </div>
        <span class="more">
          <IconButton
            icon={Ellipsis}
            size="sm"
            label={tr('Actions for {0}', a.name)}
            onclick={(e) => openMenu(e, row)}
          />
        </span>
      </li>
    {:else}
      <li class="empty">
        {rows.length
          ? tr('No images match.')
          : tr('Drop images anywhere, paste them, or use Import. PNG, JPG, WebP, GIF and SVG work.')}
      </li>
    {/each}
  </ul>

  <footer>
    {#if oversized.length}
      <Button
        icon={Shrink}
        size="sm"
        onclick={() =>
          void manager.downscale(
            doc,
            oversized.map((r) => r.asset.id),
            usage,
          )}
      >
        {tr('Downscale {0} oversized', oversized.length)}
      </Button>
    {/if}
    <Button
      icon={Trash2}
      size="sm"
      variant="ghost"
      disabled={!unused.length}
      onclick={() => (deleting = [...unused])}
    >
      {tr('Remove unused assets')}
    </Button>
  </footer>
</aside>

<ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} items={menu.items} label={tr('Image actions')} />

<Modal open={renaming !== null} title={tr('Rename image')} onclose={() => (renaming = null)}>
  <label class="field">
    <span>{tr('Name')}</span>
    <input bind:value={newName} maxlength="200" onkeydown={(e) => e.key === 'Enter' && rename()} />
  </label>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (renaming = null)}>{tr('Cancel')}</Button>
    <Button variant="primary" onclick={rename} disabled={!newName.trim()}>{tr('Rename')}</Button>
  {/snippet}
</Modal>

<Modal
  open={deleting !== null}
  title={deleting && deleting.length > 1 ? tr('Delete {0} images?', deleting.length) : tr('Delete image?')}
  onclose={() => (deleting = null)}
>
  <p class="copy">
    {#if deletingUses}
      {tr(
        '{0} in this project. Panels and shapes showing it lose their image, and image objects are removed.',
        deletingUses === 1 ? tr('It is used once') : tr('They are used {0} times', deletingUses),
      )}
    {:else}
      {tr(
        '{0} on any page.',
        deleting && deleting.length > 1 ? tr('None of them are used') : tr('It is not used'),
      )}
    {/if}
    {tr('You can undo this.')}
  </p>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (deleting = null)}>{tr('Cancel')}</Button>
    <Button variant="danger" onclick={remove}>{tr('Delete')}</Button>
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
    width: min(360px, 100%);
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
  .file {
    display: none;
  }
  .row {
    display: flex;
    gap: var(--space-3);
  }
  .search,
  .field input {
    flex: 1;
    min-width: 0;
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
  .summary {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .grid {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .card {
    position: relative;
    display: flex;
    gap: var(--space-4);
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    cursor: grab;
  }
  .card:hover,
  .card:focus-within {
    border-color: var(--color-border-strong);
  }
  .thumb {
    flex: none;
    display: grid;
    place-items: center;
    width: 72px;
    height: 72px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    color: var(--color-text-subtle);
    overflow: hidden;
  }
  .thumb.alpha {
    background-color: var(--color-surface);
    background-image:
      linear-gradient(45deg, var(--color-border) 25%, transparent 25%),
      linear-gradient(-45deg, var(--color-border) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--color-border) 75%),
      linear-gradient(-45deg, transparent 75%, var(--color-border) 75%);
    background-size: 12px 12px;
    background-position:
      0 0,
      0 6px,
      6px -6px,
      -6px 0;
  }
  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .info {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
    padding-right: var(--space-7);
  }
  .name {
    overflow: hidden;
    font-size: var(--text-md);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .dpi.low {
    color: var(--color-danger);
  }
  .dpi.fair {
    color: var(--color-warning);
  }
  .badge {
    margin-left: var(--space-2);
    padding: 0 var(--space-2);
    border-radius: var(--radius-full);
    background: var(--color-accent-soft);
    color: var(--color-text);
    font-size: var(--text-xs);
  }
  .more {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
  }
  .empty {
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--color-text-muted);
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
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
