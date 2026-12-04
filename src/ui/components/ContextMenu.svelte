<script lang="ts">
  import { tick } from 'svelte';
  import type { MenuItem } from './menu';

  interface Props {
    open: boolean;
    /** Viewport coordinates of the menu's top-left corner. */
    x: number;
    y: number;
    items: MenuItem[];
    label?: string;
    onclose?: () => void;
  }

  let { open = $bindable(false), x, y, items, label = 'Context menu', onclose }: Props = $props();

  let menu: HTMLDivElement | undefined = $state();
  let pos = $state({ x: 0, y: 0 });

  const actionable = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)'));

  $effect(() => {
    if (!open) return;
    pos = { x, y };
    tick().then(() => {
      if (!menu) return;
      const r = menu.getBoundingClientRect();
      pos = {
        x: Math.min(x, window.innerWidth - r.width - 4),
        y: Math.min(y, window.innerHeight - r.height - 4),
      };
      actionable(menu)[0]?.focus();
    });

    const onPointer = (e: PointerEvent) => {
      if (menu && !menu.contains(e.target as Node)) close();
    };
    const onBlur = () => close();
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('blur', onBlur);
    };
  });

  function close() {
    if (!open) return;
    open = false;
    onclose?.();
  }

  function onkeydown(e: KeyboardEvent) {
    if (!menu) return;
    const buttons = actionable(menu);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      buttons[(i + 1) % buttons.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  }
</script>

{#if open}
  <div
    bind:this={menu}
    class="menu"
    role="menu"
    aria-label={label}
    tabindex="-1"
    style:left="{pos.x}px"
    style:top="{pos.y}px"
    {onkeydown}
  >
    {#each items as item, i (i)}
      {#if item.kind === 'separator'}
        <div class="sep" role="separator"></div>
      {:else}
        {@const Icon = item.icon}
        <button
          type="button"
          role="menuitem"
          class:danger={item.danger}
          disabled={item.disabled}
          onclick={() => {
            close();
            item.run();
          }}
        >
          <span class="icon">
            {#if Icon}<Icon size={15} aria-hidden="true" />{/if}
          </span>
          <span class="label">{item.label}</span>
          {#if item.shortcut}<span class="shortcut">{item.shortcut}</span>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .menu {
    position: fixed;
    z-index: var(--z-dropdown);
    min-width: 200px;
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface-3);
    box-shadow: var(--shadow-lg);
    animation: appear var(--duration-normal) var(--ease-out);
  }
  .menu:focus {
    outline: none;
  }
  button {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
    height: 28px;
    padding: 0 var(--space-4);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    font-size: var(--text-md);
    text-align: left;
    cursor: pointer;
  }
  button:hover:not(:disabled),
  button:focus-visible {
    outline: none;
    background: var(--color-accent-soft);
  }
  button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .danger {
    color: var(--color-danger);
  }
  .icon {
    display: inline-grid;
    width: 16px;
    color: var(--color-text-muted);
  }
  .danger .icon {
    color: inherit;
  }
  .label {
    flex: 1;
  }
  .shortcut {
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
  }
  .sep {
    height: 1px;
    margin: var(--space-2) var(--space-3);
    background: var(--color-border);
  }
  @keyframes appear {
    from {
      opacity: 0;
      transform: scale(0.97);
    }
  }
</style>
