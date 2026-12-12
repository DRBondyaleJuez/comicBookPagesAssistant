<script lang="ts">
  import { tx } from '@ui/i18n';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    open?: boolean;
    actions?: Snippet;
    children: Snippet;
  }
  let { title: titleText, open = $bindable(true), actions, children }: Props = $props();
  const title = $derived(tx(titleText));
  const id = $props.id();
</script>

<section class="panel">
  <header>
    <button
      type="button"
      class="toggle"
      aria-expanded={open}
      aria-controls={id}
      onclick={() => (open = !open)}
    >
      <span class="chev" class:open><ChevronRight size={14} aria-hidden="true" /></span>
      <h3>{title}</h3>
    </button>
    {#if actions}<div class="actions">{@render actions()}</div>{/if}
  </header>
  {#if open}
    <div class="body" {id}>{@render children()}</div>
  {/if}
</section>

<style>
  .panel {
    border-bottom: 1px solid var(--color-border);
  }
  header {
    display: flex;
    align-items: center;
    padding: 0 var(--space-4) 0 var(--space-2);
  }
  .toggle {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 34px;
    padding: 0 var(--space-2);
    border: 0;
    background: transparent;
    cursor: pointer;
    text-align: left;
  }
  h3 {
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }
  .chev {
    display: inline-grid;
    color: var(--color-text-subtle);
    transition: transform var(--duration-normal) var(--ease-out);
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .actions {
    display: flex;
    gap: var(--space-1);
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-2) var(--space-6) var(--space-6);
  }
</style>
