<script lang="ts">
  import { tr } from '@ui/i18n';
  import { BLEND_OPTIONS } from '../lib/blendModes';
  import PenTool from '@lucide/svelte/icons/pen-tool';
  import { setElementLayer, updateElement, updateShapes } from '@core/commands';
  import { fromMm, toMm, type Fill, type ShapeElement, type Stroke, type ZLayer } from '@core/model';
  import { Button, ColorPicker, NumberField, Panel, Select, Slider, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import ToneControls from '../fx/ToneControls.svelte';
  import ShadowControls from '../fx/ShadowControls.svelte';

  let { shapes }: { shapes: ShapeElement[] } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;
  const first = $derived(shapes[0]!);
  const ids = $derived(shapes.map((s) => s.id));
  const key = $derived(ids.join());
  const pageId = $derived(editor.currentPageId);

  type Patch = Parameters<typeof updateShapes.apply>[1]['patch'];
  function patch(p: Patch, merge?: string) {
    if (pageId) doc.run(updateShapes, { pageId, ids, patch: p, merge: merge && `${merge}-${key}` });
  }

  // Fill
  type FillKind = 'none' | 'color' | 'gradient' | 'image' | 'tone';
  const fillKind = $derived<FillKind>(first.fill.type);
  const baseColor = $derived(
    first.fill.type === 'color'
      ? first.fill.color
      : first.fill.type === 'gradient'
        ? first.fill.from
        : first.fill.type === 'tone'
          ? (first.fill.tone.background ?? '#ffffff')
          : '#ffffff',
  );
  function setFillKind(kind: FillKind) {
    if (kind === 'image') return;
    const fill: Fill =
      kind === 'none'
        ? { type: 'none' }
        : kind === 'color'
          ? { type: 'color', color: baseColor }
          : kind === 'tone'
            ? {
                type: 'tone',
                tone: {
                  pattern: 'dots',
                  lpi: 50,
                  angle: 45,
                  value: 0.2,
                  color: '#17161c',
                  background: baseColor,
                },
              }
            : { type: 'gradient', from: baseColor, to: '#17161c', angle: 90 };
    patch({ fill });
  }
  function setGradient(change: Partial<{ from: string; to: string; angle: number }>, merge?: string) {
    if (first.fill.type !== 'gradient') return;
    patch({ fill: { ...first.fill, ...change } }, merge);
  }

  // Stroke (dash patterns are proportional to the width, as for panels)
  type StrokeStyle = 'solid' | 'dashed' | 'dotted' | 'none';
  const STROKES: { value: StrokeStyle; label: string }[] = [
    { value: 'solid', label: 'Solid' },
    { value: 'dashed', label: 'Dashed' },
    { value: 'dotted', label: 'Dotted' },
    { value: 'none', label: 'None' },
  ];
  function styleOf(s: Stroke): StrokeStyle {
    if (s.width <= 0) return 'none';
    if (!s.dash.length) return 'solid';
    return s.dash[0]! <= s.width * 1.01 ? 'dotted' : 'dashed';
  }
  function dashFor(style: StrokeStyle, width: number): number[] {
    const w = Math.max(width, 0.1);
    if (style === 'dashed') return [w * 4, w * 2.5];
    if (style === 'dotted') return [w, w * 1.8];
    return [];
  }
  const strokeStyle = $derived(styleOf(first.stroke));
  function setStrokeStyle(style: StrokeStyle) {
    const width = style === 'none' ? 0 : first.stroke.width > 0 ? first.stroke.width : 0.5;
    patch({ stroke: { width, dash: dashFor(style, width) } });
  }
  function setStrokeWidth(value: number) {
    const width = Math.max(0, mm(value));
    const style = strokeStyle === 'none' ? 'solid' : strokeStyle;
    patch({ stroke: { width, dash: dashFor(width > 0 ? style : 'none', width) } });
  }

  const DEFAULT_SHADOW = { color: '#000000', opacity: 0.35, blur: 2, offsetX: 1, offsetY: 1.5 };

  const allTop = $derived(
    !!pageId && shapes.every((s) => doc.project.pages[pageId]?.elements.some((e) => e.id === s.id)),
  );
  function setLayer(zLayer: ZLayer) {
    if (pageId) doc.run(setElementLayer, { pageId, ids, zLayer });
  }
  function setOpacity(opacity: number) {
    if (pageId) doc.run(updateElement, { pageId, ids, patch: { opacity }, merge: `opacity-${key}` });
  }
  const editable = $derived(shapes.length === 1 && (first.shape === 'polygon' || first.shape === 'path'));
</script>

<Panel title={shapes.length > 1 ? tr('{0} shapes', shapes.length) : tr('Shape')}>
  <div class="stack">
    <Select
      label={tr('Fill')}
      value={fillKind}
      options={[
        { value: 'none', label: tr('None') },
        { value: 'color', label: tr('Color') },
        { value: 'gradient', label: tr('Gradient') },
        { value: 'tone', label: tr('Screentone') },
        // Images are placed by dropping one on the shape.
        ...(first.fill.type === 'image' ? [{ value: 'image' as const, label: tr('Image') }] : []),
      ]}
      onchange={setFillKind}
    />
    {#if first.fill.type === 'color'}
      <ColorPicker
        label={tr('Fill color')}
        value={first.fill.color}
        onchange={(color) => patch({ fill: { type: 'color', color } }, 'fill')}
      />
    {:else if first.fill.type === 'gradient'}
      <ColorPicker
        label={tr('From')}
        value={first.fill.from}
        onchange={(from) => setGradient({ from }, 'grad-from')}
      />
      <ColorPicker label={tr('To')} value={first.fill.to} onchange={(to) => setGradient({ to }, 'grad-to')} />
      <NumberField
        label={tr('Angle')}
        unit="°"
        min={-360}
        max={360}
        step={15}
        precision={0}
        value={first.fill.angle}
        onchange={(angle) => setGradient({ angle })}
      />
    {:else if first.fill.type === 'tone'}
      <ToneControls
        tone={first.fill.tone}
        onchange={(tone, merge) => patch({ fill: { type: 'tone', tone } }, merge)}
      />
    {/if}

    <div class="grid">
      <Select label={tr('Stroke')} value={strokeStyle} options={STROKES} onchange={setStrokeStyle} />
      <NumberField
        label={tr('Stroke width')}
        {unit}
        {precision}
        min={0}
        step={0.1}
        value={show(first.stroke.width)}
        onchange={setStrokeWidth}
      />
    </div>
    {#if first.stroke.width > 0}
      <ColorPicker
        label={tr('Stroke color')}
        value={first.stroke.color}
        onchange={(color) => patch({ stroke: { color } }, 'stroke')}
      />
    {/if}
    {#if first.shape === 'rect'}
      <NumberField
        label={tr('Corner radius')}
        {unit}
        {precision}
        min={0}
        value={show(first.cornerRadius)}
        onchange={(v) => patch({ cornerRadius: Math.max(0, mm(v)) })}
      />
    {/if}
    {#if first.shape === 'path'}
      <Toggle label={tr('Closed path')} checked={first.closed} onchange={(closed) => patch({ closed })} />
    {/if}
    <Slider
      label={tr('Opacity')}
      min={0}
      max={1}
      step={0.01}
      precision={2}
      defaultValue={1}
      value={first.opacity}
      oninput={setOpacity}
      onchange={setOpacity}
    />
    <Select
      label={tr('Blend mode')}
      value={first.blendMode}
      options={BLEND_OPTIONS}
      onchange={(blendMode) => patch({ blendMode })}
    />
    {#if editable}
      <Button icon={PenTool} size="sm" onclick={() => (editor.editingShapeId = first.id)}>
        {tr('Edit points')}
      </Button>
    {/if}
  </div>
</Panel>

{#if first.shape === 'star' && first.burst}
  <Panel title={tr('Burst')}>
    <div class="stack">
      <NumberField
        label={tr('Spikes')}
        min={3}
        max={64}
        step={1}
        precision={0}
        value={first.burst.points}
        onchange={(points) => patch({ burst: { points: Math.round(Math.min(64, Math.max(3, points))) } })}
      />
      <Slider
        label={tr('Inner radius')}
        min={0.05}
        max={1}
        step={0.01}
        precision={2}
        value={first.burst.innerRadius}
        oninput={(innerRadius) => patch({ burst: { innerRadius } }, 'inner')}
        onchange={(innerRadius) => patch({ burst: { innerRadius } }, 'inner')}
      />
      <Slider
        label={tr('Jitter')}
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={first.burst.jitter}
        oninput={(jitter) => patch({ burst: { jitter } }, 'jitter')}
        onchange={(jitter) => patch({ burst: { jitter } }, 'jitter')}
      />
    </div>
  </Panel>
{/if}

<Panel title={tr('Effects')}>
  <div class="stack">
    <ShadowControls
      shadow={first.shadow}
      defaults={DEFAULT_SHADOW}
      onchange={(shadow, merge) => patch({ shadow }, merge)}
    />
  </div>
</Panel>

<Panel title={tr('Frame')}>
  <div class="stack">
    <Toggle
      label={tr('Acts as panel')}
      checked={first.actsAsPanel}
      onchange={(actsAsPanel) => patch({ actsAsPanel, ...(actsAsPanel && { knockout: true }) })}
    />
    <Toggle
      label={tr('Knock out panels below')}
      checked={first.knockout}
      onchange={(knockout) => patch({ knockout })}
    />
    {#if allTop}
      <Select
        label={tr('Layer')}
        value={first.zLayer}
        options={[
          { value: 'above', label: tr('Above panels') },
          { value: 'below', label: tr('Below panels') },
        ]}
        onchange={setLayer}
      />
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
</style>
