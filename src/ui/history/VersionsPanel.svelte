<script lang="ts">
  import { formatDate, tr, tx } from '@ui/i18n';
  import Eye from '@lucide/svelte/icons/eye';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Save from '@lucide/svelte/icons/save';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { RETENTION_CHOICES } from '@core/history';
  import type { SnapshotSummary } from '@services/storage';
  import { Button, IconButton, PageThumbnail, Panel, Select, toasts } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getSessionContext } from '../stores/session.svelte';
  import VersionPreview from './VersionPreview.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const versions = getSessionContext().versions;

  let saving = $state(false);
  let name = $state('');
  let input: HTMLInputElement | undefined = $state();
  let previewing = $state<SnapshotSummary | null>(null);

  function openSave() {
    name = `Version ${versions.versions.filter((v) => v.kind === 'manual').length + 1}`;
    saving = true;
    requestAnimationFrame(() => input?.select());
  }
  // The palette and the File menu ask for the form.
  let seen = editor.saveVersionRequest;
  $effect(() => {
    if (editor.saveVersionRequest !== seen) {
      seen = editor.saveVersionRequest;
      openSave();
    }
  });

  async function save() {
    const v = await versions.save(name);
    saving = false;
    toasts.show(`Saved version “${v.name}”`, { kind: 'success' });
  }

  async function restore(v: SnapshotSummary) {
    previewing = null;
    if (await versions.restore(v.id))
      toasts.show(`Restored “${v.name}”`, { action: { label: 'Undo', run: () => doc.undo() } });
  }

  const retention = $derived(
    RETENTION_CHOICES.find(
      (c) =>
        c.policy.maxAuto === versions.retention.maxAuto &&
        c.policy.maxAgeDays === versions.retention.maxAgeDays,
    )?.value ?? '20',
  );

  const when = (iso: string) =>
    formatDate(iso, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<Panel title={tr('Versions')}>
  <div class="stack">
    {#if saving}
      <form
        class="save"
        onsubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label class="field">
          <span>{tr('Version name')}</span>
          <input bind:this={input} bind:value={name} maxlength="200" spellcheck="false" />
        </label>
        <div class="row">
          <Button type="submit" variant="primary" size="sm" icon={Save}>{tr('Save')}</Button>
          <Button variant="ghost" size="sm" onclick={() => (saving = false)}>{tr('Cancel')}</Button>
        </div>
      </form>
    {:else}
      <Button icon={Save} size="sm" onclick={openSave}>{tr('Save version…')}</Button>
    {/if}

    <ul class="list" aria-label={tr('Saved versions')}>
      {#each versions.versions as v (v.id)}
        <li class="version">
          <button
            type="button"
            class="thumb"
            aria-label={tr('Preview {0}', v.name)}
            onclick={() => (previewing = v)}
          >
            {#if v.cover}<PageThumbnail page={v.cover} settings={v.settings} />{/if}
          </button>
          <div class="info">
            <span class="name">{v.kind === 'auto' ? tx(v.name) : v.name}</span>
            <span class="meta">
              {when(v.createdAt)} · {v.pageCount}
              {v.pageCount === 1 ? tr('page') : tr('pages')}
            </span>
            {#if v.kind === 'auto'}<span class="badge" title={tx(v.reason ?? undefined)}>
                {tr('Automatic')}
              </span>{/if}
          </div>
          <div class="actions">
            <IconButton
              icon={Eye}
              size="sm"
              label={tr('Preview {0}', v.name)}
              onclick={() => (previewing = v)}
            />
            <IconButton
              icon={RotateCcw}
              size="sm"
              label={tr('Restore {0}', v.name)}
              onclick={() => void restore(v)}
            />
            <IconButton
              icon={Trash2}
              size="sm"
              label={tr('Delete {0}', v.name)}
              onclick={() => void versions.remove(v.id)}
            />
          </div>
        </li>
      {:else}
        <li class="empty">
          {tr('No versions yet. Save one before a big change; automatic ones are taken as you work.')}
        </li>
      {/each}
    </ul>

    <Select
      label={tr('Keep automatic versions')}
      value={retention}
      options={RETENTION_CHOICES.map((c) => ({ value: c.value, label: c.label }))}
      onchange={(value) => {
        const choice = RETENTION_CHOICES.find((c) => c.value === value);
        if (choice) void versions.setRetention(choice.policy);
      }}
    />
  </div>
</Panel>

{#if previewing}
  <VersionPreview
    version={previewing}
    onclose={() => (previewing = null)}
    onrestore={() => previewing && void restore(previewing)}
  />
{/if}

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .save {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .field input {
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    font-size: var(--text-md);
    color: var(--color-text);
  }
  .field input:focus {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
  }
  .row {
    display: flex;
    gap: var(--space-2);
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    max-height: 360px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .version {
    display: grid;
    grid-template-columns: 40px 1fr auto;
    align-items: center;
    gap: var(--space-3);
  }
  .thumb {
    width: 40px;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    cursor: pointer;
    overflow: hidden;
  }
  .info {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
  .name {
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .badge {
    align-self: flex-start;
    padding: 0 var(--space-2);
    border-radius: var(--radius-full);
    background: var(--color-surface-2);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .actions {
    display: flex;
  }
  .empty {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
</style>
