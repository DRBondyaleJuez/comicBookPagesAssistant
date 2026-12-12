<script lang="ts">
  import { formatNumber, localizeDecimals, tr } from '@ui/i18n';
  import Combine from '@lucide/svelte/icons/combine';
  import Rows3 from '@lucide/svelte/icons/rows-3';
  import { mergePanels, splitPanelGrid, updatePanels } from '@core/commands';
  import {
    computeLayout,
    computePanels,
    panelBorderSides,
    panelMetrics,
    SIDES,
    type Side,
  } from '@core/layout';
  import {
    formatLength,
    fromMm,
    liveArea,
    toMm,
    type Panel as LayoutPanel,
    type PanelSideExtent,
    type Shadow,
    type Stroke,
    type Tone,
  } from '@core/model';
  import ToneControls from '../fx/ToneControls.svelte';
  import ShadowControls from '../fx/ShadowControls.svelte';
  import { Button, ColorPicker, NumberField, Panel, Select, Slider, Toggle } from '../components';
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
    { value: 'none', label: 'None (borderless)' },
  ];
  const EXTENTS: { value: PanelSideExtent; label: string }[] = [
    { value: 'live', label: 'Live area' },
    { value: 'trim', label: 'Trim' },
    { value: 'bleed', label: 'Bleed' },
  ];
  const SIDE_LABEL: Record<Side, string> = { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' };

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

  const layout = $derived(pageId ? doc.project.pages[pageId]?.layout : undefined);
  /** Outer sides of the selected panels that lie on the live area (and so can extend). */
  const outerSides = $derived.by((): Side[] => {
    if (!layout) return [];
    const live = liveArea(settings);
    const shapes = computeLayout(layout, live).panels.filter((s) => ids.includes(s.id));
    const found = new Set(shapes.flatMap((s) => panelBorderSides(s.polygon, live)));
    return SIDES.filter((s) => found.has(s));
  });
  const metrics = $derived.by(() => {
    if (!layout || panels.length !== 1) return null;
    const shape = computePanels(layout, settings).find((s) => s.id === first.id);
    return shape ? panelMetrics(shape.polygon, settings) : null;
  });
  const fmt = (v: number) => localizeDecimals(formatLength(v, unit, settings.dpi));

  function bleedAll(extent: PanelSideExtent) {
    patch({ extent: Object.fromEntries(outerSides.map((s) => [s, extent])) });
  }

  const filled = $derived(first.fill.type === 'color');
  const fillColor = $derived(
    first.fill.type === 'color'
      ? first.fill.color
      : first.fill.type === 'tone'
        ? (first.fill.tone.background ?? '#ffffff')
        : '#ffffff',
  );
  const DEFAULT_TONE: Tone = {
    pattern: 'dots',
    lpi: 50,
    angle: 45,
    value: 0.2,
    color: '#17161c',
    background: null,
  };
  const DEFAULT_SHADOW: Shadow = { color: '#000000', opacity: 0.35, blur: 2.5, offsetX: 1.2, offsetY: 1.6 };
  function setTone(on: boolean) {
    patch({
      fill: on
        ? { type: 'tone', tone: { ...DEFAULT_TONE, background: filled ? fillColor : null } }
        : filled || first.fill.type !== 'tone' || first.fill.tone.background === null
          ? { type: 'none' }
          : { type: 'color', color: first.fill.tone.background },
    });
  }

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

<Panel title={panels.length > 1 ? tr('{0} panels', panels.length) : tr('Panel')}>
  <div class="stack">
    {#if metrics}
      <dl class="facts" aria-label={tr('Panel size')}>
        <dt>{tr('Size')}</dt>
        <dd>{fmt(metrics.width)} × {fmt(metrics.height)}</dd>
        <dt>{tr('Page area')}</dt>
        <dd>{formatNumber(metrics.pageShare * 100, 1)} %</dd>
      </dl>
    {/if}
    <div class="grid">
      <Select label={tr('Border')} value={borderStyle} options={STYLES} onchange={setStyle} />
      <NumberField
        label={tr('Width')}
        {unit}
        {precision}
        min={0}
        step={0.1}
        value={show(first.border.width)}
        onchange={setWidth}
      />
      <NumberField
        label={tr('Corner radius')}
        {unit}
        {precision}
        min={0}
        value={show(first.cornerRadius)}
        onchange={(v) => patch({ cornerRadius: Math.max(0, mm(v)) })}
      />
    </div>
    <ColorPicker
      label={tr('Border color')}
      value={first.border.color}
      onchange={(color) => patch({ border: { color } }, `panel-border-${ids.join()}`)}
    />
    {#if first.border.width > 0}
      <Slider
        label={tr('Inked look')}
        min={0}
        max={1}
        step={0.05}
        precision={2}
        defaultValue={0}
        value={first.borderEffect.rough}
        oninput={(rough) => patch({ borderEffect: { rough } }, `panel-rough-${ids.join()}`)}
        onchange={(rough) => patch({ borderEffect: { rough } }, `panel-rough-${ids.join()}`)}
      />
      <Toggle
        label={tr('Double line')}
        checked={first.borderEffect.double}
        onchange={(double) => patch({ borderEffect: { double } })}
      />
    {/if}
    <Toggle
      label={tr('Background color')}
      checked={filled}
      onchange={(on) => patch({ fill: on ? { type: 'color', color: fillColor } : { type: 'none' } })}
    />
    {#if filled}
      <ColorPicker
        label={tr('Panel background')}
        value={fillColor}
        onchange={(color) => patch({ fill: { type: 'color', color } }, `panel-fill-${ids.join()}`)}
      />
    {/if}
    <Toggle label={tr('Screentone')} checked={first.fill.type === 'tone'} onchange={setTone} />
    {#if first.fill.type === 'tone'}
      <ToneControls
        tone={first.fill.tone}
        onchange={(tone, merge) =>
          patch({ fill: { type: 'tone', tone } }, merge && `panel-${merge}-${ids.join()}`)}
      />
    {/if}
    <ShadowControls
      shadow={first.shadow}
      defaults={DEFAULT_SHADOW}
      onchange={(shadow, merge) => patch({ shadow }, merge && `panel-${merge}-${ids.join()}`)}
    />
  </div>
</Panel>

{#if outerSides.length}
  <Panel title={tr('Extend to page edge')}>
    <div class="stack">
      <div class="grid">
        {#each outerSides as side (side)}
          <Select
            label={SIDE_LABEL[side]}
            value={first.extent[side]}
            options={EXTENTS}
            onchange={(v) => patch({ extent: { [side]: v } })}
          />
        {/each}
      </div>
      <div class="row">
        <Button size="sm" onclick={() => bleedAll('bleed')}>{tr('Bleed all outer sides')}</Button>
        <Button size="sm" variant="ghost" onclick={() => bleedAll('live')}>{tr('Reset')}</Button>
      </div>
    </div>
  </Panel>
{/if}

{#if panels.length === 1}
  <Panel title={tr('Split')}>
    <div class="stack">
      <div class="grid">
        <Select
          label={tr('Split into')}
          value={axis}
          options={[
            { value: 'rows', label: tr('Rows') },
            { value: 'columns', label: tr('Columns') },
          ]}
          onchange={(v) => (axis = v)}
        />
        <NumberField
          label={tr('Count')}
          min={2}
          max={12}
          step={1}
          precision={0}
          value={count}
          onchange={(v) => (count = v)}
        />
      </div>
      <label class="text-field">
        <span>{tr('Ratios (optional)')}</span>
        <input type="text" placeholder="e.g. 1:2:1" bind:value={ratioText} spellcheck="false" />
      </label>
      <Button icon={Rows3} size="sm" onclick={split}>{tr('Split into {0} {1}', ratios.length, axis)}</Button>
    </div>
  </Panel>
{:else}
  <Panel title={tr('Merge')}>
    <Button icon={Combine} size="sm" onclick={merge}>{tr('Merge panels')}</Button>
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
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-2) var(--space-4);
    margin: 0;
    font-size: var(--text-sm);
  }
  .facts dt {
    color: var(--color-text-muted);
  }
  .facts dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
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
