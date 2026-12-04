<script lang="ts">
  import type { LucideIcon } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  interface Props extends HTMLButtonAttributes {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    size?: 'sm' | 'md' | 'lg';
    icon?: LucideIcon;
    children?: Snippet;
  }

  let {
    variant = 'secondary',
    size = 'md',
    icon: Icon,
    children,
    type = 'button',
    class: className = '',
    ...rest
  }: Props = $props();
</script>

<button {type} class="btn {variant} {size} {className}" {...rest}>
  {#if Icon}<Icon size={size === 'sm' ? 14 : 16} strokeWidth={2} aria-hidden="true" />{/if}
  {@render children?.()}
</button>

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    height: var(--control-h-md);
    padding: 0 var(--space-5);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    font-size: var(--text-md);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    transition:
      background-color var(--duration-fast),
      border-color var(--duration-fast),
      color var(--duration-fast),
      transform var(--duration-fast);
  }
  .btn:active:not(:disabled) {
    transform: translateY(1px);
  }
  .btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .sm {
    height: var(--control-h-sm);
    padding: 0 var(--space-4);
    font-size: var(--text-sm);
    gap: var(--space-2);
  }
  .lg {
    height: var(--control-h-lg);
    padding: 0 var(--space-6);
    font-size: var(--text-lg);
  }
  .primary {
    background: var(--color-accent);
    color: var(--color-text-on-accent);
  }
  .primary:hover:not(:disabled) {
    background: var(--color-accent-hover);
  }
  .secondary {
    background: var(--color-surface-2);
    border-color: var(--color-border);
  }
  .secondary:hover:not(:disabled) {
    background: var(--color-surface-3);
    border-color: var(--color-border-strong);
  }
  .ghost {
    background: transparent;
    color: var(--color-text-muted);
  }
  .ghost:hover:not(:disabled) {
    background: var(--color-surface-2);
    color: var(--color-text);
  }
  .danger {
    background: var(--color-danger-soft);
    color: var(--color-danger);
    border-color: color-mix(in srgb, var(--color-danger) 35%, transparent);
  }
  .danger:hover:not(:disabled) {
    background: var(--color-danger);
    color: white;
  }
</style>
