<script lang="ts">
  import PenTool from '@lucide/svelte/icons/pen-tool';
  import { setElementLayer, updateElement, updateShapes } from '@core/commands';
  import {
    fromMm,
    toMm,
    type BlendMode,
    type Fill,
    type ShapeElement,
    type Stroke,
    type ZLayer,
  } from '@core/model';
  import { Button, ColorPicker, NumberField, Panel, Select, Slider, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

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
  type FillKind = 'none' | 'color' | 'gradient' | 'image';
  const fillKind = $derived<FillKind>(first.fill.type);
  const baseColor = $derived(
    first.fill.type === 'color'
      ? first.fill.color
      : first.fill.type === 'gradient'
        ? first.fill.from
        : '#ffffff',
  );
  function setFillKind(kind: FillKind) {
    if (kind === 'image') return;
    const fill: Fill =
      kind === 'none'
        ? { type: 'none' }
        : kind === 'color'
          ? { type: 'color', color: baseColor }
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

  const BLENDS: { value: BlendMode; label: string }[] = [
    { value: 'normal', label: 'Normal' },
    { value: 'multiply', label: 'Multiply' },
    { value: 'screen', label: 'Screen' },
    { value: 'overlay', label: 'Overlay' },
    { value: 'darken', label: 'Darken' },
    { value: 'lighten', label: 'Lighten' },
    { value: 'color-dodge', label: 'Color dodge' },
    { value: 'color-burn', label: 'Color burn' },
    { value: 'hard-light', label: 'Hard light' },
    { value: 'soft-light', label: 'Soft light' },
    { value: 'difference', label: 'Difference' },
    { value: 'luminosity', label: 'Luminosity' },
  ];

  const DEFAULT_SHADOW = { color: '#000000', opacity: 0.35, blur: 2, offsetX: 1, offsetY: 1.5 };
  const shadow = $derived(first.shadow);
  function setShadow(change: Partial<typeof DEFAULT_SHADOW>, merge?: string) {
    patch({ shadow: { ...(first.shadow ?? DEFAULT_SHADOW), ...change } }, merge);
  }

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

<Panel title={shapes.length > 1 ? `${shapes.length} shapes` : 'Shape'}>
  <div class="stack">
    <Select
      label="Fill"
      value={fillKind}
      options={[
        { value: 'none', label: 'None' },
        { value: 'color', label: 'Color' },
        { value: 'gradient', label: 'Gradient' },
        // Images are placed by dropping one on the shape.
        ...(first.fill.type === 'image' ? [{ value: 'image' as const, label: 'Image' }] : []),
      ]}
      onchange={setFillKind}
    />
    {#if first.fill.type === 'color'}
      <ColorPicker
        label="Fill color"
        value={first.fill.color}
        onchange={(color) => patch({ fill: { type: 'color', color } }, 'fill')}
      />
    {:else if first.fill.type === 'gradient'}
      <ColorPicker
        label="From"
        value={first.fill.from}
        onchange={(from) => setGradient({ from }, 'grad-from')}
      />
      <ColorPicker label="To" value={first.fill.to} onchange={(to) => setGradient({ to }, 'grad-to')} />
      <NumberField
        label="Angle"
        unit="°"
        min={-360}
        max={360}
        step={15}
        precision={0}
        value={first.fill.angle}
        onchange={(angle) => setGradient({ angle })}
      />
    {/if}

    <div class="grid">
      <Select label="Stroke" value={strokeStyle} options={STROKES} onchange={setStrokeStyle} />
      <NumberField
        label="Stroke width"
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
        label="Stroke color"
        value={first.stroke.color}
        onchange={(color) => patch({ stroke: { color } }, 'stroke')}
      />
    {/if}
    {#if first.shape === 'rect'}
      <NumberField
        label="Corner radius"
        {unit}
        {precision}
        min={0}
        value={show(first.cornerRadius)}
        onchange={(v) => patch({ cornerRadius: Math.max(0, mm(v)) })}
      />
    {/if}
    {#if first.shape === 'path'}
      <Toggle label="Closed path" checked={first.closed} onchange={(closed) => patch({ closed })} />
    {/if}
    <Slider
      label="Opacity"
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
      label="Blend mode"
      value={first.blendMode}
      options={BLENDS}
      onchange={(blendMode) => patch({ blendMode })}
    />
    {#if editable}
      <Button icon={PenTool} size="sm" onclick={() => (editor.editingShapeId = first.id)}>Edit points</Button>
    {/if}
  </div>
</Panel>

{#if first.shape === 'star' && first.burst}
  <Panel title="Burst">
    <div class="stack">
      <NumberField
        label="Spikes"
        min={3}
        max={64}
        step={1}
        precision={0}
        value={first.burst.points}
        onchange={(points) => patch({ burst: { points: Math.round(Math.min(64, Math.max(3, points))) } })}
      />
      <Slider
        label="Inner radius"
        min={0.05}
        max={1}
        step={0.01}
        precision={2}
        value={first.burst.innerRadius}
        oninput={(innerRadius) => patch({ burst: { innerRadius } }, 'inner')}
        onchange={(innerRadius) => patch({ burst: { innerRadius } }, 'inner')}
      />
      <Slider
        label="Jitter"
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

<Panel title="Effects">
  <div class="stack">
    <Toggle
      label="Drop shadow"
      checked={shadow !== null}
      onchange={(on) => patch({ shadow: on ? { ...DEFAULT_SHADOW } : null })}
    />
    {#if shadow}
      <ColorPicker
        label="Shadow color"
        value={shadow.color}
        onchange={(color) => setShadow({ color }, 'shadow-color')}
      />
      <Slider
        label="Shadow opacity"
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={shadow.opacity}
        oninput={(opacity) => setShadow({ opacity }, 'shadow-opacity')}
        onchange={(opacity) => setShadow({ opacity }, 'shadow-opacity')}
      />
      <div class="grid three">
        <NumberField
          label="Blur"
          {unit}
          {precision}
          min={0}
          value={show(shadow.blur)}
          onchange={(v) => setShadow({ blur: Math.max(0, mm(v)) })}
        />
        <NumberField
          label="Offset X"
          {unit}
          {precision}
          value={show(shadow.offsetX)}
          onchange={(v) => setShadow({ offsetX: mm(v) })}
        />
        <NumberField
          label="Offset Y"
          {unit}
          {precision}
          value={show(shadow.offsetY)}
          onchange={(v) => setShadow({ offsetY: mm(v) })}
        />
      </div>
    {/if}
  </div>
</Panel>

<Panel title="Frame">
  <div class="stack">
    <Toggle
      label="Acts as panel"
      checked={first.actsAsPanel}
      onchange={(actsAsPanel) => patch({ actsAsPanel, ...(actsAsPanel && { knockout: true }) })}
    />
    <Toggle
      label="Knock out panels below"
      checked={first.knockout}
      onchange={(knockout) => patch({ knockout })}
    />
    {#if allTop}
      <Select
        label="Layer"
        value={first.zLayer}
        options={[
          { value: 'above', label: 'Above panels' },
          { value: 'below', label: 'Below panels' },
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
  .grid.three {
    grid-template-columns: 1fr 1fr 1fr;
  }
  .grid :global(.field),
  .grid :global(.box) {
    width: 100%;
  }
</style>
