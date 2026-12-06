<script lang="ts">
  import { setLayoutGutter } from '@core/commands';
  import { rowGutterRatio } from '@core/layout';
  import { fromMm, liveArea, toMm, type LayoutGraph, type PageId } from '@core/model';
  import { Button, NumberField, Panel } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';

  let { pageId, layout }: { pageId: PageId; layout: LayoutGraph } = $props();

  const doc = getDocumentContext();
  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const ratio = $derived(rowGutterRatio(layout, liveArea(settings)));
  const RATIOS = [1, 1.5, 2];

  function setGutter(value: number) {
    const gutter = Math.max(0, Math.round(toMm(value, unit, settings.dpi) * 1000) / 1000);
    // Keep the row/column ratio when there is one.
    doc.run(setLayoutGutter, { pageId, gutter, ...(ratio !== null && { rowRatio: ratio }) });
  }
  function setRatio(rowRatio: number) {
    doc.run(setLayoutGutter, { pageId, gutter: layout.gutter, rowRatio: Math.max(0, rowRatio) });
  }
</script>

<Panel title="Page layout">
  <div class="stack">
    <div class="grid">
      <NumberField
        label="Gutter"
        {unit}
        {precision}
        min={0}
        step={0.5}
        value={fromMm(layout.gutter, unit, settings.dpi)}
        onchange={setGutter}
      />
      <NumberField
        label="Row gutter ×"
        min={0}
        max={10}
        step={0.25}
        precision={2}
        value={ratio ?? 1}
        onchange={setRatio}
      />
    </div>
    <div class="row" role="group" aria-label="Gutter ratio presets">
      {#each RATIOS as r (r)}
        <Button
          size="sm"
          variant={ratio === r ? 'primary' : 'secondary'}
          aria-pressed={ratio === r}
          onclick={() => setRatio(r)}
        >
          {r === 1 ? 'Even' : `Rows ×${r}`}
        </Button>
      {/each}
      {#if layout.gutter !== settings.defaultGutter}
        <Button
          size="sm"
          variant="ghost"
          onclick={() =>
            doc.run(setLayoutGutter, {
              pageId,
              gutter: settings.defaultGutter,
              ...(ratio !== null && { rowRatio: ratio }),
            })}
        >
          Project gutter
        </Button>
      {/if}
    </div>
    {#if ratio === null}
      <p class="note">Dividers have their own gutters. A ratio resets them.</p>
    {/if}
  </div>
</Panel>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
  .grid :global(.field),
  .grid :global(.box) {
    width: 100%;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
</style>
