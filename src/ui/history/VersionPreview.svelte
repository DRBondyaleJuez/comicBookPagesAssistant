<script lang="ts">
  import { formatDate, tr, tx } from '@ui/i18n';
  import Download from '@lucide/svelte/icons/download';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import { orderedPageIds } from '@core/model';
  import type { SnapshotRecord, SnapshotSummary } from '@services/storage';
  import { Button, Modal, PageThumbnail, toasts } from '../components';
  import { getSessionContext } from '../stores/session.svelte';

  let {
    version,
    onclose,
    onrestore,
  }: { version: SnapshotSummary; onclose: () => void; onrestore: () => void } = $props();

  const versions = getSessionContext().versions;
  let open = $state(true);
  let record = $state.raw<SnapshotRecord | null>(null);
  let name = $state('');

  $effect(() => {
    const id = version.id;
    name = version.name;
    void versions.get(id).then((r) => (record = r ?? null));
  });

  const pages = $derived(
    record ? orderedPageIds(record.project).flatMap((id) => record!.project.pages[id] ?? []) : [],
  );

  async function exportFile() {
    const result = await versions.exportCbpm(version.id);
    if (result?.missing)
      toasts.show(`${result.missing} image${result.missing === 1 ? ' was' : 's were'} missing and left out`, {
        kind: 'warning',
      });
  }

  async function rename() {
    if (name.trim() && name.trim() !== version.name) await versions.rename(version.id, name);
  }
</script>

<Modal bind:open title={tr('Version: {0}', version.name)} width="760px" {onclose}>
  <div class="head">
    <label class="field">
      <span>{tr('Name')}</span>
      <input
        bind:value={name}
        onblur={rename}
        onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
    <p class="meta">
      {formatDate(version.createdAt)} · {version.pageCount}
      {version.pageCount === 1 ? tr('page') : tr('pages')}{version.reason ? ` · ${tx(version.reason)}` : ''}
    </p>
  </div>
  <p class="note">{tr('A read-only look at this version. Restoring it is one step you can undo.')}</p>
  <ol class="pages" aria-label={tr('Pages in this version')}>
    {#each pages as page, i (page.id)}
      <li>
        <PageThumbnail {page} settings={record!.project.settings} label={tr('Page {0}', i + 1)} />
        <span>{i + 1}{page.title ? ` · ${page.title}` : ''}</span>
      </li>
    {/each}
  </ol>
  {#snippet footer()}
    <Button variant="ghost" icon={Download} onclick={() => void exportFile()}>{tr('Export as .cbpm')}</Button>
    <Button variant="ghost" onclick={() => (open = false)}>{tr('Close')}</Button>
    <Button variant="primary" icon={RotateCcw} onclick={onrestore}>{tr('Restore this version')}</Button>
  {/snippet}
</Modal>

<style>
  .head {
    display: flex;
    align-items: end;
    gap: var(--space-5);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .field input {
    width: 260px;
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    font-size: var(--text-md);
    color: var(--color-text);
  }
  .meta,
  .note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .note {
    margin: var(--space-4) 0;
  }
  .pages {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: var(--space-5);
    max-height: 52vh;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .pages li {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
</style>
