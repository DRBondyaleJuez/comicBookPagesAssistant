<script lang="ts">
  import { untrack } from 'svelte';
  import { allElementIds, orderedPageIds } from '@core/model';
  import { Resizer } from '../components';
  import { DocumentState, setDocumentContext } from '../stores/document.svelte';
  import { EditorState, setEditorContext } from '../stores/editor.svelte';
  import { setSessionContext, type ProjectSession } from '../stores/session.svelte';
  import CanvasArea from './CanvasArea.svelte';
  import Inspector from './Inspector.svelte';
  import Storyboard from '../story/Storyboard.svelte';
  import PageSorter from './PageSorter.svelte';
  import StatusBar from './StatusBar.svelte';
  import TopBar from './TopBar.svelte';
  import TemplateGallery from '../templates/TemplateGallery.svelte';
  import { ElementActions, setElementActionsContext } from './elementActions';
  import { handleShortcut } from './shortcuts';

  let { session }: { session: ProjectSession } = $props();

  // The session is fixed for the lifetime of the editor.
  // svelte-ignore state_referenced_locally
  setSessionContext(session);
  // svelte-ignore state_referenced_locally
  const doc = setDocumentContext(new DocumentState(session.store));
  const editor = setEditorContext(new EditorState());
  const actions = setElementActionsContext(new ElementActions(doc, editor));
  // Tests read the view and selection through this hook.
  if (import.meta.env.DEV) (window as unknown as { cbpmEditor?: EditorState }).cbpmEditor = editor;

  // Keep the current page and the selection valid as pages are added, removed or undone.
  $effect(() => {
    const pages = doc.project.pages;
    const current = editor.currentPageId;
    untrack(() => {
      if (!current || !pages[current]) {
        const first = orderedPageIds(doc.project)[0];
        if (first) editor.openPage(first);
        else editor.currentPageId = null;
        return;
      }
      const kept = editor.selectedPageIds.filter((id) => pages[id]);
      if (!kept.includes(current)) kept.push(current);
      if (
        kept.length !== editor.selectedPageIds.length ||
        kept.some((id, i) => id !== editor.selectedPageIds[i])
      ) {
        editor.selectedPageIds = kept;
      }
    });
  });

  // Element selection belongs to the current page: clear it on page change, drop deleted elements.
  let selectionPage: string | null = null;
  $effect(() => {
    const pageId = editor.currentPageId;
    const page = pageId ? doc.project.pages[pageId] : undefined;
    untrack(() => {
      if (pageId !== selectionPage) {
        selectionPage = pageId;
        editor.selectElements([]);
        editor.selectLayout({ panels: [], edges: [] });
        editor.hoveredPanelId = null;
        editor.hoveredEdgeId = null;
        editor.hoveredNodeId = null;
        editor.invalidNodeId = null;
        editor.canvasHint = null;
        editor.isolatedGroupId = null;
        editor.editingShapeId = null;
        return;
      }
      const panels = new Set(page?.layout.panels.map((p) => p.id));
      const edges = new Set(page?.layout.edges.map((e) => e.id));
      editor.selectLayout({
        panels: editor.selectedPanelIds.filter((id) => panels.has(id)),
        edges: editor.selectedEdgeIds.filter((id) => edges.has(id)),
      });
      if (editor.hoveredPanelId && !panels.has(editor.hoveredPanelId)) editor.hoveredPanelId = null;
      if (editor.hoveredEdgeId && !edges.has(editor.hoveredEdgeId)) editor.hoveredEdgeId = null;
      const ids = new Set(page ? allElementIds(page.elements) : []);
      if (editor.isolatedGroupId && !ids.has(editor.isolatedGroupId)) editor.isolatedGroupId = null;
      editor.selectElements(editor.selectedElementIds.filter((id) => ids.has(id)));
    });
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented) return;
    if (handleShortcut(e, doc, editor, actions)) e.preventDefault();
  }
</script>

<svelte:window {onkeydown} />

<div class="shell">
  <TopBar />
  <div class="main">
    {#if editor.view === 'storyboard'}
      <Storyboard />
    {:else}
      <div class="side" style:width="{editor.leftWidth}px">
        <PageSorter />
      </div>
      <Resizer
        bind:size={editor.leftWidth}
        side="left"
        min={180}
        max={420}
        label="Resize pages panel"
        onresize={() => editor.persistLayout()}
      />
      <div class="canvas-wrap">
        <CanvasArea />
        {#if editor.templatesOpen}<TemplateGallery />{/if}
      </div>
    {/if}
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

<style>
  .canvas-wrap {
    position: relative;
    flex: 1;
    display: flex;
    min-width: 0;
  }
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
