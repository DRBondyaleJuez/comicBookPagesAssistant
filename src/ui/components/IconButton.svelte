<script lang="ts">
  import { tx } from '@ui/i18n';
  import type { LucideIcon } from '@lucide/svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { tooltip, type TooltipPlacement } from './tooltip';

  interface Props extends HTMLButtonAttributes {
    icon: LucideIcon;
    /** Accessible name, also shown as the tooltip. */
    label: string;
    shortcut?: string;
    active?: boolean;
    size?: 'sm' | 'md' | 'lg';
    placement?: TooltipPlacement;
  }

  let {
    icon: Icon,
    label: labelText,
    shortcut,
    active = false,
    size = 'md',
    placement = 'bottom',
    type = 'button',
    class: className = '',
    ...rest
  }: Props = $props();
  const label = $derived(tx(labelText));

  const iconSize = $derived(size === 'sm' ? 14 : size === 'lg' ? 20 : 17);
</script>

<button
  {type}
  class="icon-btn {size} {className}"
  class:active
  aria-label={label}
  aria-pressed={active ? true : undefined}
  use:tooltip={{ text: label, shortcut, placement }}
  {...rest}
>
  <Icon size={iconSize} strokeWidth={1.9} aria-hidden="true" />
</button>

<style>
  .icon-btn {
    display: inline-grid;
    place-items: center;
    width: var(--control-h-md);
    height: var(--control-h-md);
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition:
      background-color var(--duration-fast),
      color var(--duration-fast);
  }
  .icon-btn:hover:not(:disabled) {
    background: var(--color-surface-2);
    color: var(--color-text);
  }
  .icon-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .active,
  .active:hover:not(:disabled) {
    background: var(--color-accent-soft);
    color: var(--color-accent);
  }
  .sm {
    width: var(--control-h-sm);
    height: var(--control-h-sm);
    border-radius: var(--radius-sm);
  }
  .lg {
    width: var(--control-h-lg);
    height: var(--control-h-lg);
  }
</style>
