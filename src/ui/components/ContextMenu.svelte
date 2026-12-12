<script lang="ts">
  import { tx } from '@ui/i18n';
  import Check from '@lucide/svelte/icons/check';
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

  let { open = $bindable(false), x, y, items, label: labelText = 'Context menu', onclose }: Props = $props();
  const label = $derived(tx(labelText));

  let menu: HTMLDivElement | undefined = $state();
  let pos = $state({ x: 0, y: 0 });

  const actionable = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]:not(:disabled)'));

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
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      // Move within a swatch row.
      const el = document.activeElement as HTMLElement | null;
      if (!el?.closest('.swatches')) return;
      e.preventDefault();
      buttons[(i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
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
      {:else if item.kind === 'label'}
        <div class="heading" role="presentation">{tx(item.label)}</div>
      {:else if item.kind === 'swatches'}
        <div class="swatches" role="group" aria-label={tx(item.label)}>
          {#each item.colors as color (color)}
            <button
              type="button"
              role="menuitemradio"
              class="swatch"
              aria-checked={item.selected === color}
              aria-label="{tx(item.label)} {color}"
              style:background={color}
              onclick={() => {
                close();
                item.run(color);
              }}
            ></button>
          {/each}
        </div>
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
          <span class="label">{item.raw ? item.label : tx(item.label)}</span>
          {#if item.checked}<Check size={14} aria-hidden="true" />{/if}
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
  .heading {
    padding: var(--space-3) var(--space-4) var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-subtle);
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
  }
  .swatches .swatch {
    width: 18px;
    height: 18px;
    padding: 0;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.25);
  }
  .swatches .swatch:hover,
  .swatches .swatch:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: 1px;
  }
  .swatches .swatch[aria-checked='true'] {
    outline: 2px solid var(--color-text);
    outline-offset: 2px;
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
