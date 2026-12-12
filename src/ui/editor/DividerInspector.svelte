<script lang="ts">
  import { tr } from '@ui/i18n';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { removeDividers, setDividerGutter } from '@core/commands';
  import { fromMm, toMm, type LayoutEdge } from '@core/model';
  import { Button, NumberField, Panel } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  let { edges, pageGutter }: { edges: LayoutEdge[]; pageGutter: number } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const ids = $derived(edges.map((e) => e.id));
  const overridden = $derived(edges.some((e) => e.gutter !== undefined));
  const gutter = $derived(edges[0]?.gutter ?? pageGutter);

  function setGutter(value: number | null) {
    const pageId = editor.currentPageId;
    if (!pageId) return;
    const mm = value === null ? null : Math.max(0, Math.round(toMm(value, unit, settings.dpi) * 1000) / 1000);
    doc.run(setDividerGutter, { pageId, edgeIds: ids, gutter: mm });
  }

  function remove() {
    const pageId = editor.currentPageId;
    if (!pageId) return;
    doc.run(removeDividers, { pageId, edgeIds: ids });
    editor.selectLayout({ edges: [] });
  }
</script>

<Panel title={edges.length > 1 ? tr('{0} dividers', edges.length) : tr('Divider')}>
  <div class="stack">
    <div class="row">
      <NumberField
        label={tr('Gutter')}
        {unit}
        {precision}
        min={0}
        step={0.5}
        value={fromMm(gutter, unit, settings.dpi)}
        onchange={(v) => setGutter(v)}
      />
      <Button size="sm" variant="ghost" disabled={!overridden} onclick={() => setGutter(null)}>
        {tr('Use page gutter')}
      </Button>
    </div>
    <Button icon={Trash2} size="sm" variant="danger" onclick={remove}>
      {tr('Delete divider (merge panels)')}
    </Button>
  </div>
</Panel>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .row {
    display: flex;
    align-items: flex-end;
    gap: var(--space-4);
  }
</style>
