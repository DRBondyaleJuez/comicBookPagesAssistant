<script lang="ts">
  import { orderedPageIds } from '@core/model';
  import { Resizer, Toaster } from '../components';
  import { DocumentState, setDocumentContext } from '../stores/document.svelte';
  import { EditorState, setEditorContext } from '../stores/editor.svelte';
  import { setSessionContext, type ProjectSession } from '../stores/session.svelte';
  import CanvasArea from './CanvasArea.svelte';
  import Inspector from './Inspector.svelte';
  import PageList from './PageList.svelte';
  import StatusBar from './StatusBar.svelte';
  import TopBar from './TopBar.svelte';
  import { handleShortcut } from './shortcuts';

  let { session }: { session: ProjectSession } = $props();

  // The session is fixed for the lifetime of the editor.
  // svelte-ignore state_referenced_locally
  setSessionContext(session);
  // svelte-ignore state_referenced_locally
  const doc = setDocumentContext(new DocumentState(session.store));
  const editor = setEditorContext(new EditorState());

  // Keep the current page valid as pages are added, removed or undone.
  $effect(() => {
    const ids = orderedPageIds(doc.project);
    if (!editor.currentPageId || !doc.project.pages[editor.currentPageId]) {
      editor.currentPageId = ids[0] ?? null;
    }
  });

  function onkeydown(e: KeyboardEvent) {
    if (handleShortcut(e, doc, editor)) e.preventDefault();
  }
</script>

<svelte:window {onkeydown} />

<div class="shell">
  <TopBar />
  <div class="main">
    <div class="side" style:width="{editor.leftWidth}px">
      <PageList />
    </div>
    <Resizer
      bind:size={editor.leftWidth}
      side="left"
      min={180}
      max={420}
      label="Resize pages panel"
      onresize={() => editor.persistLayout()}
    />
    <CanvasArea />
    <Resizer
      bind:size={editor.rightWidth}
      side="right"
      min={240}
      max={480}
      label="Resize inspector"
      onresize={() => editor.persistLayout()}
    />
    <div class="side" style:width="{editor.rightWidth}px">
      <Inspector />
    </div>
  </div>
  <StatusBar />
</div>
<Toaster />

<style>
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .main {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .side {
    flex: none;
    min-width: 0;
    z-index: var(--z-sidebar);
  }
</style>
