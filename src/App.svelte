<script lang="ts">
  import { DocumentStore } from '@core/commands';
  import { createProject } from '@core/model';
  import Gallery from '@ui/dev/Gallery.svelte';
  import EditorShell from '@ui/editor/EditorShell.svelte';

  const showGallery = new URLSearchParams(location.search).has('gallery');

  // Until storage lands (ROADMAP 1.1), the editor opens a fresh in-memory project.
  const store = new DocumentStore(createProject({ name: 'Untitled comic', chapters: 2, pagesPerChapter: 4 }));

  // Expose the store for debugging; the typed automation API comes in ROADMAP 9.1.
  if (import.meta.env.DEV) (window as unknown as { cbpmStore?: DocumentStore }).cbpmStore = store;
</script>

{#if showGallery}
  <Gallery />
{:else}
  <EditorShell {store} />
{/if}
