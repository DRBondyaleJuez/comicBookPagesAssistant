<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Pencil from '@lucide/svelte/icons/pencil';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import X from '@lucide/svelte/icons/x';
  import {
    DEFAULT_SHORTCUTS,
    FIXED_SHORTCUTS,
    SHORTCUT_GROUPS,
    chordFromEvent,
    formatChord,
  } from '@core/keymap';
  import { fuzzyMatch } from '@core/search';
  import { Button, IconButton, Kbd, Modal, toasts } from '../components';
  import { getEditorContext } from '../stores/editor.svelte';
  import { isMac, keymap } from '../stores/keymap.svelte';

  const editor = getEditorContext();

  let query = $state('');
  /** The action waiting for its new keys. */
  let recording = $state<string | null>(null);

  const fmt = (chord: string) => formatChord(chord, isMac);
  const MAC_MODIFIERS: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥' };
  /** Fixed keys include lone modifiers, which are not chords. */
  const fixedKey = (k: string) => (isMac ? MAC_MODIFIERS[k] : k === 'Mod' ? 'Ctrl' : undefined) ?? fmt(k);
  const matches = (label: string, keys: string[]) =>
    !query.trim() || !!fuzzyMatch(query, `${tx(label)} ${label} ${keys.map(fmt).join(' ')}`);

  const groups = $derived(
    SHORTCUT_GROUPS.map((group) => ({
      group,
      rows: DEFAULT_SHORTCUTS.filter((d) => d.group === group && matches(d.label, keymap.keys(d.id))),
    })).filter((g) => g.rows.length),
  );
  const fixed = $derived(FIXED_SHORTCUTS.filter((f) => matches(f.label, f.keys)));

  function announce(displaced: string[]) {
    if (displaced.length)
      toasts.show(`That shortcut was taken from: ${displaced.map((l) => tx(l)).join(', ')}`);
  }

  function onRecordKey(e: KeyboardEvent, id: string) {
    if (recording !== id) return;
    // Esc cancels (and must not close the sheet).
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      recording = null;
      return;
    }
    const chord = chordFromEvent(e);
    if (!chord) return; // a modifier on its own: wait for the key
    recording = null;
    announce(keymap.set(id, [chord]));
  }

  function close() {
    recording = null;
    query = '';
  }
</script>

<Modal bind:open={editor.shortcutsOpen} title={tr('Keyboard shortcuts')} width="820px" onclose={close}>
  <div class="top">
    <input
      class="filter"
      type="search"
      placeholder={tr('Search shortcuts')}
      aria-label={tr('Search shortcuts')}
      bind:value={query}
    />
    <Button
      variant="ghost"
      size="sm"
      icon={RotateCcw}
      disabled={!Object.keys(keymap.overrides).length}
      onclick={() => keymap.resetAll()}
    >
      {tr('Reset all')}
    </Button>
  </div>
  <p class="help">{tr('Click a shortcut to change it, then press the new keys. Esc cancels.')}</p>
  <div class="columns">
    {#each groups as { group, rows } (group)}
      <section>
        <h3>{tx(group)}</h3>
        <ul>
          {#each rows as row (row.id)}
            {@const keys = keymap.keys(row.id)}
            <li class:custom={keymap.isCustom(row.id)}>
              <span class="label">{tx(row.label)}</span>
              <button
                type="button"
                class="keys"
                class:recording={recording === row.id}
                aria-label={tr(
                  '{0}: {1}. Change',
                  tx(row.label),
                  keys.length ? keys.map(fmt).join(' or ') : tr('no shortcut'),
                )}
                onclick={() => (recording = recording === row.id ? null : row.id)}
                onkeydown={(e) => onRecordKey(e, row.id)}
                onblur={() => recording === row.id && (recording = null)}
              >
                {#if recording === row.id}
                  <span class="prompt">{tr('Press keys…')}</span>
                {:else if keys.length}
                  {#each keys as k (k)}<Kbd>{fmt(k)}</Kbd>{/each}
                {:else}
                  <span class="none">{tr('None')}</span>
                {/if}
                <Pencil size={12} aria-hidden="true" />
              </button>
              {#if keys.length}
                <IconButton
                  class="remove"
                  icon={X}
                  size="sm"
                  label={tr('Remove the shortcut for {0}', tx(row.label))}
                  onclick={() => keymap.set(row.id, [])}
                />
              {/if}
              {#if keymap.isCustom(row.id)}
                <IconButton
                  icon={RotateCcw}
                  size="sm"
                  label={tr('Reset {0} to {1}', tx(row.label), row.keys.map(fmt).join(` ${tr('or')} `))}
                  onclick={() => announce(keymap.reset(row.id))}
                />
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/each}
    {#if fixed.length}
      <section>
        <h3>{tr('Canvas')}</h3>
        <ul>
          {#each fixed as row (row.label)}
            <li>
              <span class="label">{tx(row.label)}</span>
              <span class="keys fixed">
                {#each row.keys as k (k)}<Kbd>{fixedKey(k)}</Kbd>{/each}
              </span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    {#if !groups.length && !fixed.length}
      <p class="empty">{tr('No shortcut matches “{0}”.', query)}</p>
    {/if}
  </div>
</Modal>

<style>
  .top {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }
  .filter {
    flex: 1;
    height: 30px;
    padding: 0 var(--space-5);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
  }
  .help {
    margin: var(--space-4) 0 var(--space-6);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .columns {
    columns: 2 340px;
    column-gap: var(--space-9);
  }
  section {
    break-inside: avoid;
    margin-bottom: var(--space-7);
  }
  h3 {
    margin: 0 0 var(--space-3);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-muted);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 30px;
  }
  .label {
    flex: 1;
    min-width: 0;
  }
  li.custom .label::after {
    content: ' •';
    color: var(--color-accent);
  }
  .keys {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: none;
    color: var(--color-text-muted);
    font: inherit;
    cursor: pointer;
  }
  button.keys:hover,
  button.keys:focus-visible {
    border-color: var(--color-border);
  }
  button.keys :global(svg) {
    opacity: 0;
  }
  button.keys:hover :global(svg),
  button.keys:focus-visible :global(svg) {
    opacity: 1;
  }
  li :global(.remove) {
    opacity: 0;
  }
  li:hover :global(.remove),
  li:focus-within :global(.remove) {
    opacity: 1;
  }
  .keys.recording {
    border-color: var(--color-accent);
  }
  .keys.fixed {
    cursor: default;
  }
  .prompt {
    color: var(--color-accent);
    font-size: var(--text-sm);
  }
  .none {
    font-size: var(--text-sm);
  }
  .empty {
    color: var(--color-text-muted);
  }
</style>
