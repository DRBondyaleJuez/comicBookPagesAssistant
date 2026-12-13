<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import X from '@lucide/svelte/icons/x';
  import type { Snippet } from 'svelte';
  import ErrorBoundary from '../errors/ErrorBoundary.svelte';
  import IconButton from './IconButton.svelte';

  interface Props {
    open: boolean;
    title: string;
    width?: string;
    /** Close when clicking the dimmed backdrop. */
    dismissible?: boolean;
    onclose?: () => void;
    children: Snippet;
    footer?: Snippet;
  }

  let {
    open = $bindable(false),
    title: titleText,
    width = '520px',
    dismissible = true,
    onclose,
    children,
    footer,
  }: Props = $props();
  const title = $derived(tx(titleText));

  const titleId = $props.id();
  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  function close() {
    open = false;
    onclose?.();
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby={titleId}
  style:--w={width}
  oncancel={(e) => {
    e.preventDefault();
    close();
  }}
  onclick={(e) => {
    if (dismissible && e.target === dialog) close();
  }}
>
  {#if open}
    <div class="sheet">
      <header>
        <h2 id={titleId}>{title}</h2>
        <IconButton icon={X} label={tr('Close')} size="sm" onclick={close} />
      </header>
      <div class="content">
        <ErrorBoundary area="dialog" onclose={close}>{@render children()}</ErrorBoundary>
      </div>
      {#if footer}<footer>{@render footer()}</footer>{/if}
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(var(--w), calc(100vw - 32px));
    max-height: calc(100vh - 64px);
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xl);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg);
    overflow: hidden;
  }
  dialog[open] {
    animation: pop var(--duration-slow) var(--ease-out);
  }
  dialog::backdrop {
    background: var(--color-overlay);
    backdrop-filter: blur(2px);
  }
  .sheet {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 64px);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-6) var(--space-6) var(--space-4) var(--space-8);
  }
  h2 {
    font-size: var(--text-xl);
  }
  .content {
    padding: var(--space-2) var(--space-8) var(--space-8);
    overflow: auto;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-8);
    border-top: 1px solid var(--color-border);
    background: var(--color-surface-2);
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.98);
    }
  }
</style>
