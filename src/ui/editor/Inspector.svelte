<script lang="ts">
  import Layers from '@lucide/svelte/icons/layers';
  import { formatLength, liveArea } from '@core/model';
  import { Panel, Tabs, Toggle } from '../components';
  import PageStoryPanel from '../story/PageStoryPanel.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext, type InspectorTab } from '../stores/editor.svelte';
  import TransformPanel from './TransformPanel.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const tabs: { id: InspectorTab; label: string }[] = [
    { id: 'design', label: 'Design' },
    { id: 'page', label: 'Page' },
    { id: 'layers', label: 'Layers' },
  ];

  const settings = $derived(doc.project.settings);
  const pageId = $derived(editor.currentPageId);
  const live = $derived(liveArea(settings));
  const fmt = (mm: number) => formatLength(mm, settings.unit, settings.dpi);
  const selectedElements = $derived.by(() => {
    const page = pageId ? doc.project.pages[pageId] : undefined;
    const ids = new Set(editor.selectedElementIds);
    return page ? page.elements.filter((e) => ids.has(e.id)) : [];
  });

  // Selecting something on an empty selection shows its properties.
  let hadSelection = false;
  $effect(() => {
    const has = selectedElements.length > 0;
    if (has && !hadSelection && editor.inspectorTab === 'page') editor.inspectorTab = 'design';
    hadSelection = has;
  });
</script>

<aside class="inspector" aria-label="Inspector">
  <div class="tabs"><Tabs {tabs} bind:value={editor.inspectorTab} label="Inspector sections" /></div>

  <div class="scroll">
    {#if editor.inspectorTab === 'page' && pageId}
      {#key pageId}<PageStoryPanel {pageId} />{/key}
    {:else if editor.inspectorTab === 'design'}
      {#if selectedElements.length}<TransformPanel elements={selectedElements} />{/if}
      <Panel title="Page format">
        <dl class="facts">
          <dt>Trim size</dt>
          <dd>{fmt(settings.width)} × {fmt(settings.height)}</dd>
          <dt>Bleed</dt>
          <dd>{fmt(settings.bleed)}</dd>
          <dt>Padding (top / bottom)</dt>
          <dd>{fmt(settings.padding.top)} / {fmt(settings.padding.bottom)}</dd>
          <dt>Padding (left / right)</dt>
          <dd>{fmt(settings.padding.left)} / {fmt(settings.padding.right)}</dd>
          <dt>Live area</dt>
          <dd>{fmt(live.width)} × {fmt(live.height)}</dd>
          <dt>Gutter</dt>
          <dd>{fmt(settings.defaultGutter)}</dd>
          <dt>Resolution</dt>
          <dd>{settings.dpi} DPI</dd>
          <dt>Reading direction</dt>
          <dd>{settings.readingDirection === 'ltr' ? 'Left to right' : 'Right to left'}</dd>
        </dl>
      </Panel>
      <Panel title="Overlays">
        <Toggle
          label="Bleed area"
          bind:checked={editor.overlays.bleed}
          onchange={() => editor.persistLayout()}
        />
        <Toggle
          label="Live area (padding)"
          bind:checked={editor.overlays.liveArea}
          onchange={() => editor.persistLayout()}
        />
        <Toggle
          label="10 mm grid"
          bind:checked={editor.overlays.grid}
          onchange={() => editor.persistLayout()}
        />
      </Panel>
    {:else if editor.inspectorTab === 'layers'}
      <div class="empty">
        <Layers size={28} strokeWidth={1.5} aria-hidden="true" />
        <p>Layers appear here once you add shapes, images and text.</p>
        <p class="hint">Coming in Phase 2.</p>
      </div>
    {/if}
  </div>
</aside>

<style>
  .inspector {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--color-surface);
  }
  .tabs {
    padding: var(--space-4) var(--space-5);
    border-bottom: 1px solid var(--color-border);
  }
  .scroll {
    flex: 1;
    overflow: auto;
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-3) var(--space-5);
    margin: 0;
    font-size: var(--text-sm);
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-10) var(--space-8);
    text-align: center;
    color: var(--color-text-muted);
  }
  .hint {
    font-size: var(--text-sm);
    color: var(--color-text-subtle);
  }
</style>
