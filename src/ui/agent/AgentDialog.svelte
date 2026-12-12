<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Bot from '@lucide/svelte/icons/bot';
  import Copy from '@lucide/svelte/icons/copy';
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import Unplug from '@lucide/svelte/icons/unplug';
  import { openEditor } from '../api/appApi';
  import { Button, IconButton, Modal, Toggle, toasts } from '../components';
  import { agentLink as link } from './agentLink.svelte';

  // The code is only good while it is on screen.
  $effect(() => {
    if (link.dialogOpen && link.status === 'off') link.wait();
  });
  function onclose() {
    if (link.status === 'waiting') link.disconnect();
  }

  const message = $derived(tr('Connect to my comic with the code {0}', link.code ?? ''));
  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      toasts.show('Copied');
    } catch {
      toasts.show('The browser did not allow copying', { kind: 'error' });
    }
  }

  function showPage() {
    const pageId = link.lastChange?.pageId;
    const editor = openEditor()?.editor;
    if (!pageId || !editor) return;
    editor.view = 'canvas';
    editor.openPage(pageId);
    link.dialogOpen = false;
  }
</script>

<Modal
  bind:open={link.dialogOpen}
  title={link.status === 'connected' ? tr('AI agent') : tr('Connect AI agent')}
  width="460px"
  {onclose}
>
  {#if link.status === 'connected'}
    <div class="who">
      <span class="badge" class:paused={link.paused}><Bot size={20} aria-hidden="true" /></span>
      <div>
        <strong>{link.client}</strong>
        <p role="status">
          {link.paused
            ? tr('Paused: its requests are refused.')
            : tr('Connected. It can read and change your comics.')}
        </p>
      </div>
    </div>
    <p class="muted">
      {#if link.lastChange}
        {tr('Changes: {0}. Last: {1}', link.changes, tx(link.lastChange.label))}
        {#if link.lastChange.page}
          <button type="button" class="link" onclick={showPage}>
            {tr('Go to page {0}', link.lastChange.page)}
          </button>
        {/if}
      {:else}
        {tr('It has not changed anything yet.')}
      {/if}
    </p>
    <Toggle
      label={tr('Follow its changes from page to page')}
      checked={link.follow}
      onchange={(on) => link.setFollow(on)}
    />
    <p class="muted">
      {tr('Every change can be undone. A version is saved before its first one: see History → Versions.')}
    </p>
  {:else}
    <p>
      {tr(
        'An AI agent that has this app’s MCP server can read and change your comics while you watch. Give it this code:',
      )}
    </p>
    <div class="code">
      <output aria-label={tr('Pairing code')}>{link.code ?? ''}</output>
      <IconButton icon={Copy} label={tr('Copy a message with the code')} onclick={() => void copy()} />
    </div>
    <p class="muted" role="status">
      {tr('Waiting for the agent… The code works once, while this window is open.')}
    </p>
    <p class="muted">
      {tr(
        'Not set up yet? tools/mcp-server/README.md explains how to add the server to Claude Code and other agents.',
      )}
    </p>
  {/if}
  {#snippet footer()}
    {#if link.status === 'connected'}
      <Button variant="ghost" icon={Unplug} onclick={() => link.disconnect()}>{tr('Disconnect')}</Button>
      <Button icon={link.paused ? Play : Pause} onclick={() => (link.paused = !link.paused)}>
        {link.paused ? tr('Resume agent') : tr('Pause agent')}
      </Button>
    {:else}
      <Button variant="ghost" onclick={() => ((link.dialogOpen = false), onclose())}>{tr('Cancel')}</Button>
    {/if}
  {/snippet}
</Modal>

<style>
  p {
    margin: 0 0 var(--space-4);
    line-height: 1.5;
  }
  .muted {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .who {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    margin-bottom: var(--space-4);
  }
  .who p {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .badge {
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: var(--radius-full);
    background: var(--color-accent-soft);
    color: var(--color-accent);
  }
  .badge.paused {
    background: var(--color-surface-3);
    color: var(--color-text-muted);
  }
  .code {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    margin: var(--space-5) 0;
    padding: var(--space-5);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
  output {
    font-family: var(--font-mono);
    font-size: var(--text-xl);
    font-weight: var(--weight-semibold);
    letter-spacing: 0.08em;
    user-select: all;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
