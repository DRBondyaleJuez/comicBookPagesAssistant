<script lang="ts">
  import type { ProjectRepository } from '@services/storage';
  import { onDestroy } from 'svelte';
  import { toasts } from '../components';
  import { router } from '../router.svelte';
  import { ProjectSession } from '../stores/session.svelte';
  import EditorShell from './EditorShell.svelte';

  let { id, repo }: { id: string; repo: ProjectRepository } = $props();

  let session = $state<ProjectSession | null>(null);
  let failed = $state<string | null>(null);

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
      session = new ProjectSession(loaded.project, repo);
      if (import.meta.env.DEV) (window as unknown as { cbpmStore?: unknown }).cbpmStore = session.store;
    } catch (err) {
      failed = err instanceof Error ? err.message : String(err);
    }
  }

  onDestroy(() => void session?.close());
</script>

{#if session}
  <EditorShell {session} />
{:else if failed}
  <div class="state" role="alert">Could not open this project: {failed}</div>
{:else}
  <div class="state" aria-busy="true">Opening…</div>
{/if}

<style>
  .state {
    display: grid;
    place-items: center;
    height: 100%;
    color: var(--color-text-muted);
  }
</style>
