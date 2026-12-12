<script lang="ts">
  import { formatDate, tr, tx } from '@ui/i18n';
  import Bot from '@lucide/svelte/icons/bot';
  import Code from '@lucide/svelte/icons/code';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import MousePointer2 from '@lucide/svelte/icons/mouse-pointer-2';
  import Settings2 from '@lucide/svelte/icons/settings-2';
  import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
  import type { CommandSource } from '@core/commands';
  import { Panel } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';

  const doc = getDocumentContext();

  const ICONS = {
    ui: MousePointer2,
    api: Code,
    agent: Bot,
    assistant: WandSparkles,
    system: Settings2,
  } as const;
  const SOURCES: Record<CommandSource, string> = {
    ui: 'You',
    api: 'Automation API',
    agent: 'Agent',
    assistant: 'Assistant',
    system: 'The app',
  };

  /** Newest first: each row is the state after that step. */
  const rows = $derived(doc.history.entries.map((entry, i) => ({ entry, steps: i + 1 })).reverse());
  const index = $derived(doc.history.index);

  const time = (t: number) => formatDate(t, { hour: '2-digit', minute: '2-digit' });
</script>

<Panel title={tr('History')}>
  <ol class="list" aria-label={tr('Undo history')}>
    {#each rows as { entry, steps } (entry.id)}
      {@const Icon = ICONS[entry.source]}
      <li>
        <button
          type="button"
          class="row"
          class:undone={steps > index}
          aria-current={steps === index ? 'step' : undefined}
          title="{tx(SOURCES[entry.source])} · {time(entry.time)}{steps > index
            ? ` ${tr('· undone (click to redo)')}`
            : ''}"
          onclick={() => doc.jumpTo(steps)}
        >
          <Icon size={14} aria-label={tx(SOURCES[entry.source])} />
          <span class="label">{tx(entry.label)}</span>
          <span class="time">{time(entry.time)}</span>
        </button>
      </li>
    {/each}
    <li>
      <button
        type="button"
        class="row"
        aria-current={index === 0 ? 'step' : undefined}
        onclick={() => doc.jumpTo(0)}
      >
        <FolderOpen size={14} aria-hidden="true" />
        <span class="label">{tr('Opened')}</span>
      </button>
    </li>
  </ol>
  {#if !rows.length}
    <p class="empty">{tr('Changes you make show up here. Click one to go back to it.')}</p>
  {/if}
</Panel>

<style>
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    max-height: 320px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    padding: var(--space-2) var(--space-3);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
  }
  .row:hover {
    background: var(--color-surface-2);
  }
  .row[aria-current='step'] {
    background: var(--color-accent-soft);
  }
  .row.undone {
    color: var(--color-text-muted);
    font-style: italic;
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .time {
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
  }
  .empty {
    margin: var(--space-3) 0 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
</style>
