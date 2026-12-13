<!--
  Keeps a failure inside one part of the interface: the part is replaced by a
  short message with ways to go on, and everything around it keeps working.
-->
<script lang="ts">
  import Copy from '@lucide/svelte/icons/copy';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import type { Snippet } from 'svelte';
  import { tr, tx } from '@ui/i18n';
  import Button from '../components/Button.svelte';
  import { copyReport, errorReport, reportText } from './report';

  interface Props {
    /** Names the part in the report. */
    area: string;
    children: Snippet;
    /** Other ways to go on. After one runs, the part is tried again unless `keep` is set. */
    actions?: { label: string; run: () => unknown; keep?: boolean }[];
    /** Closes the part, when it can be closed. */
    onclose?: () => void;
    /** The part is tried again when this changes, e.g. when another page is opened. */
    resetKey?: unknown;
  }
  let { area, children, actions = [], onclose, resetKey }: Props = $props();

  let retry = $state.raw<(() => void) | null>(null);
  let failedAt: unknown;

  function onerror(err: unknown, reset: () => void) {
    console.error(err);
    failedAt = resetKey;
    retry = reset;
  }
  function tryAgain() {
    const reset = retry;
    retry = null;
    reset?.();
  }
  $effect(() => {
    if (retry && resetKey !== failedAt) tryAgain();
  });
</script>

<svelte:boundary {onerror}>
  {@render children()}
  {#snippet failed(error)}
    {@const report = errorReport(error, area)}
    <div class="failed" role="alert" data-testid="error-{area}">
      <TriangleAlert size={24} aria-hidden="true" />
      <h2>{tr('This part stopped working')}</h2>
      <p>
        {tr('The rest of the app and your comic are still here. Try again, or use one of the other buttons.')}
      </p>
      <div class="actions">
        <Button variant="primary" icon={RotateCcw} onclick={tryAgain}>{tr('Try again')}</Button>
        {#each actions as a (a.label)}
          <Button
            onclick={() => {
              a.run();
              if (!a.keep) tryAgain();
            }}
          >
            {tx(a.label)}
          </Button>
        {/each}
        {#if onclose}<Button onclick={onclose}>{tr('Close')}</Button>{/if}
      </div>
      <details>
        <summary>{tr('Report details')}</summary>
        <p>{tr('Nothing is sent. The text counts what is in your comic but quotes none of it.')}</p>
        <pre>{reportText(report)}</pre>
        <Button size="sm" icon={Copy} onclick={() => void copyReport(report)}>{tr('Copy details')}</Button>
      </details>
    </div>
  {/snippet}
</svelte:boundary>

<style>
  .failed {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: safe center;
    gap: var(--space-4);
    min-width: 0;
    height: 100%;
    padding: var(--space-8);
    overflow: auto;
    background: var(--color-surface);
    color: var(--color-text);
    text-align: center;
  }
  .failed > :global(svg) {
    flex: none;
    color: var(--color-warning);
  }
  h2 {
    font-size: var(--text-lg);
  }
  p {
    max-width: 44ch;
    margin: 0;
    color: var(--color-text-muted);
    line-height: 1.5;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
  }
  details {
    width: min(100%, 560px);
    font-size: var(--text-sm);
  }
  summary {
    cursor: pointer;
    color: var(--color-text-muted);
  }
  details p {
    max-width: none;
    margin-top: var(--space-3);
  }
  pre {
    max-height: 220px;
    margin: var(--space-3) 0;
    padding: var(--space-4);
    overflow: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg);
    font-size: var(--text-xs);
    text-align: left;
    user-select: text;
  }
</style>
