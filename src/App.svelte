<script lang="ts">
  import { createProject } from '@core/model';
  import { ProjectRepository, getDatabase, requestPersistence } from '@services/storage';
  import { toasts } from '@ui/components';
  import Gallery from '@ui/dev/Gallery.svelte';
  import EditorShell from '@ui/editor/EditorShell.svelte';
  import { ProjectSession } from '@ui/stores/session.svelte';

  const showGallery = new URLSearchParams(location.search).has('gallery');
  const repo = new ProjectRepository(getDatabase());

  /** Opens the most recent project, or creates a first one. The home screen arrives in ROADMAP 1.2. */
  async function boot(): Promise<ProjectSession> {
    const [latest] = await repo.list();
    const loaded = latest ? await repo.load(latest.id) : undefined;
    if (loaded) {
      if (loaded.recovered)
        toasts.show('Recovered unsaved changes from your last session.', { kind: 'info' });
      return new ProjectSession(loaded.project, repo);
    }
    const project = createProject({ name: 'Untitled comic', chapters: 2, pagesPerChapter: 4 });
    await repo.save(project);
    void requestPersistence();
    return new ProjectSession(project, repo);
  }

  const session = showGallery ? null : boot();

  // Expose the store for debugging; the typed automation API comes in ROADMAP 9.1.
  if (import.meta.env.DEV && session) {
    void session.then((s) => ((window as unknown as { cbpmStore?: unknown }).cbpmStore = s.store));
  }
</script>

{#if showGallery}
  <Gallery />
{:else if session}
  {#await session}
    <div class="boot" aria-busy="true">Opening…</div>
  {:then s}
    <EditorShell session={s} />
  {:catch error}
    <div class="boot" role="alert">
      Could not open storage: {error instanceof Error ? error.message : error}
    </div>
  {/await}
{/if}

<style>
  .boot {
    display: grid;
    place-items: center;
    height: 100%;
    color: var(--color-text-muted);
  }
</style>
