<script lang="ts">
  import { tr } from '@ui/i18n';
  import { isCbpmFile } from '@services/files';
  import { openCbpmForImport } from '../files/open';
  import { untrack } from 'svelte';
  import { allElementIds, orderedPageIds, type PageId } from '@core/model';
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
  import AssetLibrary from '../assets/AssetLibrary.svelte';
  import FxGallery from '../fx/FxGallery.svelte';
  import ImageEditor from '../imaging/ImageEditor.svelte';
  import { getAssetManager, imageFiles } from '../stores/assets.svelte';
  import { ElementActions, setElementActionsContext } from './elementActions';
  import { handleShortcut } from './shortcuts';
  import { loadFonts, styleFonts } from '@canvas/text';
  import { getFontOutlines, getFontRegistry } from '@services/fonts';
  import { PageRenderer, type EncodeOptions } from '@services/export';
  import { ThumbnailState, setThumbnailContext } from '../stores/thumbnails.svelte';
  import { WeightState, setWeightContext } from '../stores/weight.svelte';
  import { PageImageState, setPageImageContext } from '../stores/pageImages.svelte';
  import ChapterOverview from '../views/ChapterOverview.svelte';
  import Reader from '../views/Reader.svelte';
  import WeightDashboard from '../metrics/WeightDashboard.svelte';
  import CommandPalette from '../palette/CommandPalette.svelte';
  import ShortcutSheet from '../palette/ShortcutSheet.svelte';
  import Tour from '../tour/Tour.svelte';
  import Console from '../console/Console.svelte';
  import { attachEditor } from '../api/appApi';
  import { agentLink } from '../agent/agentLink.svelte';
  import AssistantPanel from '../assistant/AssistantPanel.svelte';
  import { assistantLink } from '../assistant/assistantLink.svelte';
  import { tour } from '../tour/tourState.svelte';
  import ErrorBoundary from '../errors/ErrorBoundary.svelte';
  import { describeComicInReports, noteChange } from '../errors/report';
  import { saveCopy } from '../files/saveCopy';
  import { storageFull } from '../stores/storageFull.svelte';

  let { session }: { session: ProjectSession } = $props();

  // The session is fixed for the lifetime of the editor.
  // svelte-ignore state_referenced_locally
  setSessionContext(session);
  // svelte-ignore state_referenced_locally
  const doc = setDocumentContext(new DocumentState(session.store));
  const editor = setEditorContext(new EditorState());
  const actions = setElementActionsContext(new ElementActions(doc, editor));
  setWeightContext(new WeightState(doc));
  // Tests read the view and selection through this hook.
  if (import.meta.env.DEV) (window as unknown as { cbpmEditor?: EditorState }).cbpmEditor = editor;
  // The automation API (window.cbpm, the console) works on this editor while it is open.
  // svelte-ignore state_referenced_locally
  const detach = attachEditor({ store: session.store, editor });
  $effect(() => detach);
  $effect(() =>
    session.store.subscribe((event) => {
      noteChange(event);
      agentLink.note(event);
      assistantLink.note(event);
    }),
  );
  $effect(() => () => assistantLink.leave());
  const forget = describeComicInReports(() => session.store.project);
  $effect(() => forget);

  // No room left in the browser: the weight dashboard shows what to do about it.
  $effect(() => {
    if (!storageFull.full) return;
    untrack(() => {
      editor.view = 'canvas';
      editor.weightOpen = true;
    });
  });
  // Raster page thumbnails, drawn by the export renderer.
  const thumbnails = setThumbnailContext(new ThumbnailState(doc, (hash) => getAssetManager().imageUrl(hash)));
  $effect(() => () => thumbnails.dispose());
  // Whole pages at screen size: spread view, onion skin, chapter overview and reader.
  const pageImages = setPageImageContext(new PageImageState(doc, (hash) => getAssetManager().imageUrl(hash)));
  $effect(() => () => pageImages.dispose());
  // Tests and agents render pages through this hook (returns the size and a hash of the file,
  // and the RGBA at the points asked for, as shares of the width and height).
  if (import.meta.env.DEV) {
    (window as unknown as { cbpmRender?: unknown }).cbpmRender = async (
      pageId: PageId,
      { sample, ...options }: EncodeOptions & { sample?: [x: number, y: number][] },
    ) => {
      const renderer = new PageRenderer({ resolveUrl: (hash) => getAssetManager().imageUrl(hash) });
      try {
        const blob = await renderer.renderPage(doc.project, pageId, options);
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        // How far the colors are from the last render of this size (0 to 255). Not compared
        // byte for byte: GPUs may round an edge's color differently from one draw to the next.
        const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        const kept = window as unknown as { cbpmLastRender?: ImageData };
        const last = kept.cbpmLastRender;
        kept.cbpmLastRender = image;
        let change = 0;
        if (last?.width !== image.width || last.height !== image.height) change = 255;
        else
          for (let i = 0; i < image.data.length; i++)
            change = Math.max(change, Math.abs(image.data[i]! - last.data[i]!));
        const pixels = sample?.map(([x, y]) => [
          ...ctx.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data,
        ]);
        return {
          width: bitmap.width,
          height: bitmap.height,
          type: blob.type,
          bytes: blob.size,
          change,
          pixels,
        };
      } finally {
        renderer.dispose();
      }
    };
  }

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
        editor.textEdit = null;
        actions.cancelCrop();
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

  // Uploaded fonts are registered with the browser so text can use them.
  // SFX lettering reads glyph outlines from the same files.
  const fontRegistry = getFontRegistry();
  const fontOutlines = getFontOutlines();
  $effect(() => {
    const styles = { textStyles: doc.project.textStyles };
    // Text styles' faces are loaded ahead, so the first balloon is measured with its own font.
    void fontRegistry.sync({ fonts: doc.project.fonts }).then(() => loadFonts(styleFonts(styles)));
    fontOutlines.sync({ fonts: doc.project.fonts });
  });

  // Image files dropped or pasted anywhere in the editor go into the asset library.
  const assets = getAssetManager();
  let fileDrag = $state(0);
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  function ondragenter(e: DragEvent) {
    if (hasFiles(e)) fileDrag++;
  }
  function ondragleave(e: DragEvent) {
    if (hasFiles(e)) fileDrag = Math.max(0, fileDrag - 1);
    // Left the window: nothing will be dropped on the canvas.
    if (!e.relatedTarget) editor.dropTarget = null;
  }
  function ondragover(e: DragEvent) {
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }
  async function importFiles(files: File[]) {
    if (!files.length) return;
    if (!editor.assetsOpen && editor.view !== 'storyboard') {
      editor.templatesOpen = editor.fxOpen = false;
      editor.assetsOpen = true;
    }
    await assets.importFiles(doc, files);
  }
  function ondrop(e: DragEvent) {
    fileDrag = 0;
    editor.dropTarget = null;
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    void importFiles(Array.from(e.dataTransfer?.files ?? []));
  }
  /** A .cbpm dropped anywhere opens "Import pages" (before the canvas or sorter sees the drop). */
  function ondropcapture(e: DragEvent) {
    const file = Array.from(e.dataTransfer?.files ?? []).find(isCbpmFile);
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    fileDrag = 0;
    editor.dropTarget = null;
    void openCbpmForImport(file, editor);
  }
  function onpaste(e: ClipboardEvent) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    const files = imageFiles(e.clipboardData?.files);
    if (!files.length) return;
    e.preventDefault();
    void importFiles(files);
  }

  // The first-run tour starts once the sample comic is open and laid out.
  if (tour.pending) requestAnimationFrame(() => tour.start());
  $effect(() => () => {
    if (tour.active) tour.step = null;
  });

  // Ways to go on when a part of the editor fails.
  const undo = { label: 'Undo the last change', run: () => doc.undo() };
  const saveFile = { label: 'Save a copy as .cbpm', run: () => saveCopy(doc.project), keep: true };

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || tour.active) return;
    if (handleShortcut(e, doc, editor, actions)) e.preventDefault();
  }
</script>

<svelte:window
  {onkeydown}
  {ondragenter}
  {ondragleave}
  {ondragover}
  {ondrop}
  {ondropcapture}
  {onpaste}
  ondragend={() => (editor.dropTarget = null)}
/>

<div class="shell">
  <TopBar />
  <div class="main">
    {#if editor.view === 'storyboard'}
      <ErrorBoundary
        area="storyboard"
        actions={[{ label: 'Back to the canvas', run: () => (editor.view = 'canvas'), keep: true }]}
      >
        <Storyboard />
      </ErrorBoundary>
    {:else}
      <div class="side" style:width="{editor.leftWidth}px" data-tour="pages">
        <ErrorBoundary area="pages" actions={[undo]}><PageSorter /></ErrorBoundary>
      </div>
      <Resizer
        bind:size={editor.leftWidth}
        side="left"
        min={180}
        max={420}
        label={tr('Resize pages panel')}
        onresize={() => editor.persistLayout()}
      />
      <div class="canvas-wrap" data-tour="canvas">
        <ErrorBoundary area="canvas" actions={[undo, saveFile]} resetKey={editor.currentPageId}>
          <CanvasArea />
        </ErrorBoundary>
        {#if editor.templatesOpen}
          <ErrorBoundary area="templates" onclose={() => (editor.templatesOpen = false)}>
            <TemplateGallery />
          </ErrorBoundary>
        {/if}
        {#if editor.assetsOpen}
          <ErrorBoundary area="images" onclose={() => (editor.assetsOpen = false)}>
            <AssetLibrary />
          </ErrorBoundary>
        {/if}
        {#if editor.fxOpen}
          <ErrorBoundary area="effects" onclose={() => (editor.fxOpen = false)}><FxGallery /></ErrorBoundary>
        {/if}
        {#if editor.weightOpen}
          <ErrorBoundary area="weight" actions={[saveFile]} onclose={() => (editor.weightOpen = false)}>
            <WeightDashboard />
          </ErrorBoundary>
        {/if}
        {#if editor.overviewOpen}
          <ErrorBoundary area="overview" onclose={() => (editor.overviewOpen = false)}>
            <ChapterOverview />
          </ErrorBoundary>
        {/if}
      </div>
    {/if}
    <Resizer
      bind:size={editor.rightWidth}
      side="right"
      min={240}
      max={480}
      label={assistantLink.panelOpen ? tr('Resize assistant') : tr('Resize inspector')}
      onresize={() => editor.persistLayout()}
    />
    <div class="side" style:width="{editor.rightWidth}px" data-tour="inspector">
      {#if assistantLink.panelOpen}
        <ErrorBoundary area="assistant" onclose={() => (assistantLink.panelOpen = false)}>
          <AssistantPanel />
        </ErrorBoundary>
      {:else}
        <ErrorBoundary area="inspector" actions={[undo]} resetKey={editor.currentPageId}>
          <Inspector />
        </ErrorBoundary>
      {/if}
    </div>
  </div>
  {#if editor.consoleOpen}<Console />{/if}
  <StatusBar />
  {#if editor.readerOpen}<Reader />{/if}
  <CommandPalette />
  <ShortcutSheet />
  <Tour />
  {#key editor.imageEdit}
    {#if editor.imageEdit}<ImageEditor />{/if}
  {/key}
  {#if fileDrag > 0 && !editor.dropTarget}
    <div class="drop-hint" aria-hidden="true">
      <span>{tr('Drop images to add them to the library, or a .cbpm file to import its pages')}</span>
    </div>
  {/if}
</div>

<style>
  .canvas-wrap {
    position: relative;
    flex: 1;
    display: flex;
    min-width: 0;
  }
  .drop-hint {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    border: 3px dashed var(--color-accent);
    background: var(--color-overlay);
    pointer-events: none;
  }
  .drop-hint span {
    padding: var(--space-4) var(--space-6);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: var(--text-md);
    box-shadow: var(--shadow-lg);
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
