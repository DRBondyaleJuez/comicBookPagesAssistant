<script lang="ts" generics="T extends string">
  import { tx } from '@ui/i18n';
  interface Tab {
    id: T;
    label: string;
  }
  interface Props {
    tabs: Tab[];
    value: T;
    label: string;
    onchange?: (id: T) => void;
  }
  let { tabs, value = $bindable(), label: labelText, onchange }: Props = $props();
  const label = $derived(tx(labelText));
  const baseId = $props.id();

  let buttons: HTMLButtonElement[] = $state([]);

  function select(id: T) {
    value = id;
    onchange?.(id);
  }

  function onkeydown(e: KeyboardEvent, index: number) {
    let next = index;
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else return;
    e.preventDefault();
    const tab = tabs[next];
    if (tab) {
      select(tab.id);
      buttons[next]?.focus();
    }
  }
</script>

<div class="tabs" role="tablist" aria-label={label}>
  {#each tabs as tab, i (tab.id)}
    <button
      bind:this={buttons[i]}
      type="button"
      role="tab"
      id="{baseId}-{tab.id}"
      aria-selected={tab.id === value}
      tabindex={tab.id === value ? 0 : -1}
      class:selected={tab.id === value}
      onclick={() => select(tab.id)}
      onkeydown={(e) => onkeydown(e, i)}
    >
      {tx(tab.label)}
    </button>
  {/each}
</div>

<style>
  .tabs {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-1);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
  button {
    flex: 1;
    height: calc(var(--control-h-md) - 4px);
    padding: 0 var(--space-5);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition:
      background-color var(--duration-fast),
      color var(--duration-fast);
  }
  button:hover {
    color: var(--color-text);
  }
  .selected {
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-sm);
  }
</style>
