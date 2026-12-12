<script lang="ts">
  import { tr } from '@ui/i18n';
  import Bot from '@lucide/svelte/icons/bot';
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import { tooltip } from '../components';
  import { agentLink as link } from './agentLink.svelte';
</script>

{#if link.status === 'connected'}
  <span class="agent" class:paused={link.paused} data-testid="agent-chip">
    <button
      type="button"
      use:tooltip={{
        text: tr('{0} can change this comic. Click for details.', link.client),
        placement: 'top',
      }}
      onclick={() => (link.dialogOpen = true)}
    >
      <Bot size={12} aria-hidden="true" />
      {link.paused ? tr('Agent paused') : tr('Agent connected')}
    </button>
    <button
      type="button"
      aria-label={link.paused ? tr('Resume agent') : tr('Pause agent')}
      use:tooltip={{ text: link.paused ? tr('Resume agent') : tr('Pause agent'), placement: 'top' }}
      onclick={() => (link.paused = !link.paused)}
    >
      {#if link.paused}<Play size={12} aria-hidden="true" />{:else}<Pause size={12} aria-hidden="true" />{/if}
    </button>
  </span>
{/if}

<style>
  .agent {
    display: inline-flex;
    border-radius: var(--radius-full);
    background: var(--color-accent-soft);
    color: var(--color-text);
  }
  .agent.paused {
    background: var(--color-surface-2);
    color: var(--color-text-muted);
  }
  button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: 1px var(--space-3);
    border: none;
    border-radius: var(--radius-full);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  button:hover {
    background: var(--color-surface-3);
  }
</style>
