<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import CircleAlert from '@lucide/svelte/icons/circle-alert';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import Info from '@lucide/svelte/icons/info';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import X from '@lucide/svelte/icons/x';
  import { fly } from 'svelte/transition';
  import { toasts, type ToastKind } from './toast.svelte';

  const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert } as const;
  const iconFor = (k: ToastKind) => icons[k];
</script>

<div class="toaster" role="region" aria-label={tr('Notifications')} aria-live="polite">
  {#each toasts.items as t (t.id)}
    {@const Icon = iconFor(t.kind)}
    <div class="toast {t.kind}" transition:fly={{ y: 12, duration: 180 }}>
      <Icon size={16} aria-hidden="true" />
      <span class="msg">{tx(t.message)}</span>
      {#if t.action}
        <button
          type="button"
          class="action"
          onclick={() => {
            t.action?.run();
            toasts.dismiss(t.id);
          }}
        >
          {tx(t.action.label)}
        </button>
      {/if}
      <button type="button" class="close" aria-label={tr('Dismiss')} onclick={() => toasts.dismiss(t.id)}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  {/each}
</div>

<style>
  .toaster {
    position: fixed;
    bottom: calc(var(--statusbar-h) + var(--space-6));
    left: 50%;
    transform: translateX(-50%);
    z-index: var(--z-toast);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    pointer-events: none;
  }
  .toast {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 260px;
    max-width: 480px;
    padding: var(--space-4) var(--space-4) var(--space-4) var(--space-5);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface-3);
    box-shadow: var(--shadow-md);
    pointer-events: auto;
  }
  .info :global(svg:first-child) {
    color: var(--color-info);
  }
  .success :global(svg:first-child) {
    color: var(--color-success);
  }
  .warning :global(svg:first-child) {
    color: var(--color-warning);
  }
  .error :global(svg:first-child) {
    color: var(--color-danger);
  }
  .msg {
    flex: 1;
  }
  .action {
    border: 0;
    background: transparent;
    color: var(--color-accent);
    font-weight: var(--weight-semibold);
    cursor: pointer;
  }
  .close {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  .close:hover {
    background: var(--color-surface-2);
    color: var(--color-text);
  }
</style>
