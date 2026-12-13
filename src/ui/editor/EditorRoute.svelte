<script lang="ts">
  import { formatDate, tr, tx } from '@ui/i18n';
  import {
    SnapshotRepository,
    getDatabase,
    type LoadedProject,
    type ProjectRepository,
  } from '@services/storage';
  import { computePanels } from '@core/layout';
  import type { PageId, Project } from '@core/model';
  import { onDestroy } from 'svelte';
  import { Button, Modal, toasts } from '../components';
  import { router } from '../router.svelte';
  import { ProjectSession, takeCleanExit } from '../stores/session.svelte';
  import ErrorBoundary from '../errors/ErrorBoundary.svelte';
  import { saveCopy } from '../files/saveCopy';
  import EditorShell from './EditorShell.svelte';

  let { id, repo }: { id: string; repo: ProjectRepository } = $props();

  let session = $state<ProjectSession | null>(null);
  let failed = $state<string | null>(null);
  /** Unsaved changes from a session that ended without saving, waiting for an answer. */
  let recovery = $state.raw<{ saved: Project; pending: NonNullable<LoadedProject['pending']> } | null>(null);
  let recoveryOpen = $state(false);

  // svelte-ignore state_referenced_locally
  void open(id);

  async function open(projectId: string) {
    try {
      const loaded = await repo.load(projectId);
      if (!loaded) {
        toasts.show('That project no longer exists.', { kind: 'warning' });
        router.go({ name: 'home' });
        return;
      }
      if (loaded.recovered) toasts.show('Recovered unsaved changes from your last session.');
      const leftNormally = takeCleanExit(projectId);
      if (loaded.pending && leftNormally) {
        // The tab was closed or reloaded before the last save finished: nothing crashed.
        await repo.save(loaded.pending.project);
        start(loaded.pending.project);
        return;
      }
      if (loaded.pending) {
        recovery = { saved: loaded.project, pending: loaded.pending };
        recoveryOpen = true;
        return;
      }
      start(loaded.project);
    } catch (err) {
      failed = err instanceof Error ? err.message : String(err);
    }
  }

  /**
   * Answers the recovery prompt. Whichever copy is not opened is kept as a
   * version, so nothing is lost either way.
   */
  async function recover(useUnsaved: boolean) {
    const r = recovery;
    if (!r) return;
    recovery = null;
    recoveryOpen = false;
    const snapshots = new SnapshotRepository(getDatabase());
    try {
      if (useUnsaved) {
        await snapshots.add(r.saved, { name: 'Before recovering unsaved changes', kind: 'auto' });
        await repo.save(r.pending.project);
        start(r.pending.project);
        toasts.show('Recovered your unsaved changes.', { kind: 'success' });
      } else {
        await snapshots.add(r.pending.project, { name: 'Discarded unsaved changes', kind: 'auto' });
        await repo.discardPending(r.saved.id);
        start(r.saved);
        toasts.show('Opened the last saved copy. The unsaved changes are kept in History → Versions.');
      }
    } catch (err) {
      failed = err instanceof Error ? err.message : String(err);
    }
  }

  function start(project: Project) {
    try {
      session = new ProjectSession(project, repo);
      if (import.meta.env.DEV) {
        const store = session.store;
        const w = window as unknown as { cbpmStore?: unknown; cbpmPanels?: unknown };
        w.cbpmStore = store;
        // Panel outlines (after gutters) for end-to-end tests.
        w.cbpmPanels = (pageId: PageId) =>
          computePanels(store.project.pages[pageId]!.layout, store.project.settings).map((p) => ({
            id: p.id,
            polygon: p.polygon,
          }));
      }
    } catch (err) {
      failed = err instanceof Error ? err.message : String(err);
    }
  }

  onDestroy(() => void session?.close());
</script>

{#if recovery}
  <Modal
    bind:open={recoveryOpen}
    title={tr('Recover unsaved changes?')}
    dismissible={false}
    onclose={() => void recover(false)}
  >
    <p class="text">
      {tr(
        '“{0}” has changes from {1} that were never fully saved, probably because the app or the browser closed unexpectedly.',
        recovery.pending.project.name,
        formatDate(recovery.pending.savedAt),
      )}
    </p>
    <p class="text muted">
      {tr("The copy you don't open is kept as a version in History, so nothing is lost.")}
    </p>
    {#snippet footer()}
      <Button variant="ghost" onclick={() => void recover(false)}>{tr('Open the saved copy')}</Button>
      <Button variant="primary" onclick={() => void recover(true)}>{tr('Recover changes')}</Button>
    {/snippet}
  </Modal>
{:else if session}
  {@const open = session}
  <ErrorBoundary
    area="editor"
    actions={[
      { label: 'Undo the last change', run: () => open.store.undo() },
      { label: 'Save a copy as .cbpm', run: () => saveCopy(open.store.project), keep: true },
      { label: 'Reload the app', run: () => location.reload(), keep: true },
    ]}
  >
    <EditorShell session={open} />
  </ErrorBoundary>
{:else if failed}
  <div class="state" role="alert">{tr('Could not open this project: {0}', tx(failed))}</div>
{:else}
  <div class="state" aria-busy="true">{tr('Opening…')}</div>
{/if}

<style>
  .text {
    margin: 0 0 var(--space-4);
    line-height: 1.5;
  }
  .muted {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .state {
    display: grid;
    place-items: center;
    height: 100%;
    color: var(--color-text-muted);
  }
</style>
