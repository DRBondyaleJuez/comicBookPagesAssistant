<script lang="ts">
  import type { Snippet } from 'svelte';
  let { children }: { children: Snippet } = $props();
</script>

<kbd>{@render children()}</kbd>

<style>
  kbd {
    display: inline-block;
    min-width: 18px;
    padding: 0 var(--space-2);
    border: 1px solid var(--color-border-strong);
    border-bottom-width: 2px;
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    line-height: 16px;
    text-align: center;
    color: var(--color-text-muted);
  }
</style>
