<script lang="ts">
  import { tx } from '@ui/i18n';
  import { PAGE_STATUSES, STATUS_LABELS, type PageStatus } from '@core/model';

  interface Props {
    value: PageStatus;
    label?: string;
    onchange: (status: PageStatus) => void;
  }
  let { value, label: labelText = 'Status', onchange }: Props = $props();
  const label = $derived(tx(labelText));
  const id = $props.id();

  let buttons: HTMLButtonElement[] = $state([]);
  const index = $derived(PAGE_STATUSES.indexOf(value));

  function onkeydown(e: KeyboardEvent) {
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!delta) return;
    e.preventDefault();
    const next = PAGE_STATUSES[Math.min(PAGE_STATUSES.length - 1, Math.max(0, index + delta))]!;
    onchange(next);
    buttons[PAGE_STATUSES.indexOf(next)]?.focus();
  }
</script>

<div class="status-picker">
  <span class="label" id="{id}-label">{label}</span>
  <div class="steps" role="radiogroup" aria-labelledby="{id}-label">
    {#each PAGE_STATUSES as status, i (status)}
      <button
        bind:this={buttons[i]}
        type="button"
        role="radio"
        aria-checked={status === value}
        tabindex={status === value ? 0 : -1}
        class:reached={i <= index}
        style:--status="var(--color-status-{status})"
        onclick={() => onchange(status)}
        {onkeydown}
      >
        <span class="dot"></span>
        {tx(`${STATUS_LABELS[status]}||status`)}
      </button>
    {/each}
  </div>
</div>

<style>
  .status-picker {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .label {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .steps {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
  button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-2) 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  button:hover {
    color: var(--color-text);
  }
  button[aria-checked='true'] {
    background: var(--color-surface-3);
    color: var(--color-text);
    font-weight: var(--weight-semibold);
    box-shadow: var(--shadow-sm);
  }
  button:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -2px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px var(--color-border-strong);
  }
  .reached .dot {
    background: var(--status);
    box-shadow: none;
  }
</style>
