<script lang="ts">
  import Combine from '@lucide/svelte/icons/combine';
  import Rows3 from '@lucide/svelte/icons/rows-3';
  import { mergePanels, splitPanelGrid, updatePanels } from '@core/commands';
  import { fromMm, toMm, type Panel as LayoutPanel, type Stroke } from '@core/model';
  import { Button, ColorPicker, NumberField, Panel, Select, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  let { panels }: { panels: LayoutPanel[] } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  type BorderStyle = 'solid' | 'dashed' | 'dotted' | 'none';
  const STYLES: { value: BorderStyle; label: string }[] = [
    { value: 'solid', label: 'Solid' },
    { value: 'dashed', label: 'Dashed' },
    { value: 'dotted', label: 'Dotted' },
    { value: 'none', label: 'None' },
  ];

  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;
  const first = $derived(panels[0]!);
  const ids = $derived(panels.map((p) => p.id));
  const pageId = $derived(editor.currentPageId);

  /** Dash patterns are proportional to the border width. */
  function styleOf(border: Stroke): BorderStyle {
    if (border.width <= 0) return 'none';
    if (!border.dash.length) return 'solid';
    return border.dash[0]! <= border.width * 1.01 ? 'dotted' : 'dashed';
  }
  function dashFor(style: BorderStyle, width: number): number[] {
    const w = Math.max(width, 0.1);
    if (style === 'dashed') return [w * 4, w * 2.5];
    if (style === 'dotted') return [w, w * 1.8];
    return [];
  }
  const borderStyle = $derived(styleOf(first.border));

  function patch(p: Parameters<typeof updatePanels.apply>[1]['patch'], merge?: string) {
    if (!pageId) return;
    doc.run(updatePanels, { pageId, panelIds: ids, patch: p, merge });
  }

  function setStyle(style: BorderStyle) {
    const width = style === 'none' ? 0 : first.border.width > 0 ? first.border.width : 0.5;
    patch({ border: { width, dash: dashFor(style, width) } });
  }
  function setWidth(value: number) {
    const width = Math.max(0, mm(value));
    const style = borderStyle === 'none' ? 'solid' : borderStyle;
    patch({ border: { width, dash: dashFor(width > 0 ? style : 'none', width) } });
  }

  const filled = $derived(first.fill.type === 'color');
  const fillColor = $derived(first.fill.type === 'color' ? first.fill.color : '#ffffff');

  // Numeric split.
  let axis = $state<'rows' | 'columns'>('rows');
  let count = $state(2);
  let ratioText = $state('');
  const ratios = $derived.by(() => {
    const parts = ratioText
      .split(/[:,\s]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    return parts.length >= 2 ? parts : Array.from({ length: Math.max(2, Math.round(count)) }, () => 1);
  });

  function split() {
    if (!pageId || panels.length !== 1) return;
    doc.run(splitPanelGrid, { pageId, panelId: first.id, axis, ratios });
  }

  function merge() {
    if (!pageId) return;
    doc.run(mergePanels, { pageId, panelIds: ids });
  }
</script>

<Panel title={panels.length > 1 ? `${panels.length} panels` : 'Panel'}>
  <div class="stack">
    <div class="grid">
      <Select label="Border" value={borderStyle} options={STYLES} onchange={setStyle} />
      <NumberField
        label="Width"
        {unit}
        {precision}
        min={0}
        step={0.1}
        value={show(first.border.width)}
        onchange={setWidth}
      />
      <NumberField
        label="Corner radius"
        {unit}
        {precision}
        min={0}
        value={show(first.cornerRadius)}
        onchange={(v) => patch({ cornerRadius: Math.max(0, mm(v)) })}
      />
    </div>
    <ColorPicker
      label="Border color"
      value={first.border.color}
      onchange={(color) => patch({ border: { color } }, `panel-border-${ids.join()}`)}
    />
    <Toggle
      label="Background color"
      checked={filled}
      onchange={(on) => patch({ fill: on ? { type: 'color', color: fillColor } : { type: 'none' } })}
    />
    {#if filled}
      <ColorPicker
        label="Panel background"
        value={fillColor}
        onchange={(color) => patch({ fill: { type: 'color', color } }, `panel-fill-${ids.join()}`)}
      />
    {/if}
  </div>
</Panel>

{#if panels.length === 1}
  <Panel title="Split">
    <div class="stack">
      <div class="grid">
        <Select
          label="Split into"
          value={axis}
          options={[
            { value: 'rows', label: 'Rows' },
            { value: 'columns', label: 'Columns' },
          ]}
          onchange={(v) => (axis = v)}
        />
        <NumberField
          label="Count"
          min={2}
          max={12}
          step={1}
          precision={0}
          value={count}
          onchange={(v) => (count = v)}
        />
      </div>
      <label class="text-field">
        <span>Ratios (optional)</span>
        <input type="text" placeholder="e.g. 1:2:1" bind:value={ratioText} spellcheck="false" />
      </label>
      <Button icon={Rows3} size="sm" onclick={split}>Split into {ratios.length} {axis}</Button>
    </div>
  </Panel>
{:else}
  <Panel title="Merge">
    <Button icon={Combine} size="sm" onclick={merge}>Merge panels</Button>
  </Panel>
{/if}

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
  .text-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .text-field input {
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    font-size: var(--text-md);
    color: var(--color-text);
  }
  .text-field input:focus {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
  }
</style>
