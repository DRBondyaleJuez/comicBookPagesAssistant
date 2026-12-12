<script lang="ts">
  import { tr } from '@ui/i18n';
  import Copy from '@lucide/svelte/icons/copy';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import FileArchive from '@lucide/svelte/icons/file-archive';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import type { ProjectSummary } from '@services/storage';
  import { tick } from 'svelte';
  import { ContextMenu, IconButton, PageThumbnail, type MenuItem } from '../components';
  import { formatBytes, formatRelativeTime } from '../lib/format';

  interface Props {
    summary: ProjectSummary;
    onopen: () => void;
    onrename: (name: string) => void;
    onduplicate: () => void;
    onexport: () => void;
    ondelete: () => void;
  }
  let { summary, onopen, onrename, onduplicate, onexport, ondelete }: Props = $props();

  let menu = $state({ open: false, x: 0, y: 0 });
  let renaming = $state(false);
  let input: HTMLInputElement | undefined = $state();

  const aspect = $derived(summary.settings.width / summary.settings.height);

  async function startRename() {
    renaming = true;
    await tick();
    input?.select();
  }

  function finishRename(save: boolean) {
    const value = input?.value.trim();
    renaming = false;
    if (save && value && value !== summary.name) onrename(value);
  }

  const items: MenuItem[] = [
    { label: 'Open', icon: FolderOpen, run: () => onopen() },
    { label: 'Rename', icon: Pencil, run: () => void startRename() },
    { label: 'Duplicate', icon: Copy, run: () => onduplicate() },
    { label: 'Save a copy as .cbpm', icon: FileArchive, run: () => onexport() },
    { kind: 'separator' },
    { label: 'Delete', icon: Trash2, danger: true, run: () => ondelete() },
  ];

  function openMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    menu = { open: true, x: e.clientX, y: e.clientY };
  }
</script>

<article class="card" oncontextmenu={openMenu}>
  <button type="button" class="cover" onclick={onopen} aria-label={tr('Open {0}', summary.name)}>
    <span class="page" style:aspect-ratio={aspect}>
      {#if summary.cover}
        <PageThumbnail page={summary.cover} settings={summary.settings} />
      {/if}
    </span>
  </button>
  <div class="info">
    {#if renaming}
      <input
        bind:this={input}
        class="rename"
        value={summary.name}
        aria-label={tr('Project name')}
        onkeydown={(e) => {
          if (e.key === 'Enter') finishRename(true);
          if (e.key === 'Escape') finishRename(false);
        }}
        onblur={() => finishRename(true)}
      />
    {:else}
      <h3 title={summary.name} ondblclick={startRename}>{summary.name}</h3>
    {/if}
    <p>
      {summary.pageCount}
      {summary.pageCount === 1 ? tr('page') : tr('pages')} · {summary.chapterCount}
      {summary.chapterCount === 1 ? tr('chapter') : tr('chapters')}
    </p>
    <p class="muted">
      {tr('Edited {0} · {1}', formatRelativeTime(summary.updatedAt), formatBytes(summary.bytes))}
    </p>
    <div class="more">
      <IconButton
        icon={Ellipsis}
        label={tr('More actions for {0}', summary.name)}
        size="sm"
        onclick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          menu = { open: true, x: r.left, y: r.bottom + 4 };
        }}
      />
    </div>
  </div>
</article>

<ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} {items} label={tr('Project actions')} />

<style>
  .card {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    background: var(--color-surface);
    overflow: hidden;
    transition:
      transform var(--duration-normal) var(--ease-out),
      box-shadow var(--duration-normal),
      border-color var(--duration-normal);
  }
  .card:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-md);
    border-color: var(--color-border-strong);
  }
  .cover {
    display: grid;
    place-items: center;
    height: 220px;
    padding: var(--space-7);
    border: 0;
    background:
      radial-gradient(circle at 50% 30%, var(--color-surface-3), transparent 70%), var(--color-surface-2);
    cursor: pointer;
  }
  .page {
    display: block;
    height: calc(220px - 2 * var(--space-7));
    max-width: 100%;
    overflow: hidden;
    box-shadow: var(--shadow-page);
    background: var(--color-paper);
  }
  .info {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-5) var(--space-10) var(--space-5) var(--space-6);
  }
  h3 {
    overflow: hidden;
    font-size: var(--text-lg);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rename {
    height: var(--control-h-md);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-accent);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    font-size: var(--text-lg);
    font-weight: var(--weight-semibold);
  }
  p {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .muted {
    color: var(--color-text-subtle);
  }
  .more {
    position: absolute;
    top: var(--space-5);
    right: var(--space-4);
  }
</style>
