<script lang="ts">
  import Layers from '@lucide/svelte/icons/layers';
  import { setPageNotes, setPageStatus, setPageTitle } from '@core/commands';
  import { formatLength, liveArea, pageNumber, type PageStatus } from '@core/model';
  import { Panel, Select, Tabs, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext, type InspectorTab } from '../stores/editor.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const tabs: { id: InspectorTab; label: string }[] = [
    { id: 'design', label: 'Design' },
    { id: 'page', label: 'Page' },
    { id: 'layers', label: 'Layers' },
  ];

  const statusOptions: { value: PageStatus; label: string }[] = [
    { value: 'idea', label: 'Idea' },
    { value: 'draft', label: 'Draft' },
    { value: 'inked', label: 'Inked' },
    { value: 'lettered', label: 'Lettered' },
    { value: 'done', label: 'Done' },
  ];

  const settings = $derived(doc.project.settings);
  const pageId = $derived(editor.currentPageId);
  const page = $derived(pageId ? doc.project.pages[pageId] : undefined);
  const live = $derived(liveArea(settings));
  const fmt = (mm: number) => formatLength(mm, settings.unit, settings.dpi);
</script>

<aside class="inspector" aria-label="Inspector">
  <div class="tabs"><Tabs {tabs} bind:value={editor.inspectorTab} label="Inspector sections" /></div>

  <div class="scroll">
    {#if editor.inspectorTab === 'page' && page && pageId}
      <Panel title="Page {pageNumber(doc.project, pageId)}">
        <label class="field">
          <span>Title</span>
          <input
            type="text"
            placeholder="Untitled page"
            value={page.title}
            oninput={(e) => doc.run(setPageTitle, { pageId, title: e.currentTarget.value })}
            onblur={() => doc.store.breakMerge()}
          />
        </label>
        <Select
          label="Status"
          value={page.status}
          options={statusOptions}
          onchange={(status) => doc.run(setPageStatus, { pageIds: [pageId], status })}
        />
        <label class="field">
          <span>Notes</span>
          <textarea
            rows="6"
            placeholder="What happens on this page?"
            value={page.notes}
            oninput={(e) => doc.run(setPageNotes, { pageId, notes: e.currentTarget.value })}
            onblur={() => doc.store.breakMerge()}></textarea>
        </label>
      </Panel>
    {:else if editor.inspectorTab === 'design'}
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
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .field input,
  .field textarea {
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font-size: var(--text-md);
    resize: vertical;
  }
  .field input {
    height: var(--control-h-md);
  }
  .field input:focus,
  .field textarea:focus {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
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
