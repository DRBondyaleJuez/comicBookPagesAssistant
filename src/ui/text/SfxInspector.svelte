<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import Spline from '@lucide/svelte/icons/spline';
  import Unlink from '@lucide/svelte/icons/unlink';
  import { attachSfxPath, detachSfxPath, updateSfx, type SfxPatch } from '@core/commands';
  import { SFX_WARPS } from '@core/sfx';
  import { nearestWeight, projectFontFamilies, weightName } from '@core/text';
  import {
    fromMm,
    toMm,
    type ShapeElement,
    type SfxElement,
    type SfxOutline,
    type SfxWarpKind,
  } from '@core/model';
  import { Button, ColorPicker, IconButton, NumberField, Panel, Select, Slider, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import FillPicker from '../fill/FillPicker.svelte';
  import FontPicker from './FontPicker.svelte';
  import FontManager from './FontManager.svelte';

  let { elements, pathShape = null }: { elements: SfxElement[]; pathShape?: ShapeElement | null } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const first = $derived(elements[0]!);
  const ids = $derived(elements.map((e) => e.id));
  const key = $derived(ids.join());
  const pageId = $derived(editor.currentPageId);
  const single = $derived(elements.length === 1);
  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;

  let fontsOpen = $state(false);

  function patch(p: SfxPatch, merge?: string) {
    if (pageId) doc.run(updateSfx, { pageId, ids, patch: p, merge: merge && `${merge}-${key}` });
  }

  // ---------- font ----------

  const family = $derived(projectFontFamilies(doc.project).find((f) => f.family === first.fontFamily));
  const weights = $derived(family?.weights ?? [400, 700]);
  const weightOptions = $derived(
    weights.map((w) => ({ value: String(w), label: tx(`${weightName(w)}||weight`) })),
  );
  function setFamily(fontFamily: string) {
    const f = projectFontFamilies(doc.project).find((x) => x.family === fontFamily);
    const fontWeight = f ? nearestWeight(f.weights, first.fontWeight) : first.fontWeight;
    patch({ fontFamily, fontWeight, ...(f && !f.italic && { italic: false }) });
  }

  // ---------- warp ----------

  const WARP_OPTIONS = SFX_WARPS.map((w) => ({ value: w.kind, label: w.label }));

  // ---------- fill ----------

  const assets = $derived(Object.values(doc.project.assets));
  const assetOptions = $derived(assets.map((a) => ({ value: a.id, label: a.name, raw: true })));
  function setPattern(assetId: string) {
    const asset = assets.find((a) => a.id === assetId);
    const size = first.fill.type === 'pattern' ? first.fill.size : 10;
    if (asset) patch({ fill: { type: 'pattern', assetId: asset.id, size } });
  }

  // ---------- outlines ----------

  function setOutlines(outlines: SfxOutline[], merge?: string) {
    patch({ outlines }, merge);
  }
  function patchOutline(index: number, change: Partial<SfxOutline>, merge?: string) {
    setOutlines(
      first.outlines.map((o, i) => (i === index ? { ...o, ...change } : o)),
      merge,
    );
  }
  const OUTLINE_COLORS = ['#17161c', '#ffffff', '#d7263d'];
</script>

<Panel title={single ? tr('SFX') : tr('{0} SFX', elements.length)}>
  <div class="stack">
    {#if single}
      <label class="field">
        <span>{tr('Text')}</span>
        <textarea
          rows="2"
          aria-label={tr('SFX text')}
          value={first.text}
          oninput={(e) => patch({ text: e.currentTarget.value }, 'text')}
          onblur={() => doc.store.breakMerge()}></textarea>
      </label>
    {/if}
    <FontPicker value={first.fontFamily} onchange={setFamily} onmanage={() => (fontsOpen = true)} />
    <div class="grid">
      <Select
        label={tr('Weight')}
        value={String(nearestWeight(weights, first.fontWeight))}
        options={weightOptions}
        onchange={(w) => patch({ fontWeight: Number(w) })}
      />
      <Toggle label={tr('Italic')} checked={first.italic} onchange={(italic) => patch({ italic })} />
    </div>
    <Slider
      label={tr('Letter spacing')}
      min={-0.3}
      max={1}
      step={0.01}
      precision={2}
      defaultValue={0.02}
      value={first.letterSpacing}
      oninput={(letterSpacing) => patch({ letterSpacing }, 'spacing')}
      onchange={(letterSpacing) => patch({ letterSpacing }, 'spacing')}
    />
  </div>
</Panel>

<Panel title={tr('Shape')}>
  <div class="stack">
    {#if first.path}
      <p class="note">{tr('The letters follow a path. Resize the box to reshape it.')}</p>
      <Slider
        label={tr('Start along path')}
        min={0}
        max={0.95}
        step={0.01}
        precision={2}
        defaultValue={0}
        value={first.path.start}
        oninput={(pathStart) => patch({ pathStart }, 'path-start')}
        onchange={(pathStart) => patch({ pathStart }, 'path-start')}
      />
      {#if single}
        <Button
          size="sm"
          icon={Unlink}
          onclick={() => pageId && doc.run(detachSfxPath, { pageId, id: first.id })}
        >
          {tr('Take off path')}
        </Button>
      {/if}
    {:else}
      <Select
        label={tr('Warp')}
        value={first.warp.kind}
        options={WARP_OPTIONS}
        onchange={(kind) => patch({ warp: { kind: kind as SfxWarpKind } })}
      />
      {#if first.warp.kind !== 'none'}
        <Slider
          label={tr('Amount')}
          min={-1}
          max={1}
          step={0.01}
          precision={2}
          defaultValue={0.5}
          value={first.warp.amount}
          oninput={(amount) => patch({ warp: { amount } }, 'warp')}
          onchange={(amount) => patch({ warp: { amount } }, 'warp')}
        />
      {/if}
      <Toggle
        label={tr('Stretch to fill the box')}
        checked={first.stretch}
        onchange={(stretch) => patch({ stretch })}
      />
      {#if pathShape && single}
        <Button
          size="sm"
          icon={Spline}
          onclick={() =>
            pageId && pathShape && doc.run(attachSfxPath, { pageId, id: first.id, pathId: pathShape.id })}
        >
          {tr('Put on selected path')}
        </Button>
      {:else if single}
        <p class="note">
          {tr('To set the letters on a curve, draw a path with the pen (P), then select both.')}
        </p>
      {/if}
    {/if}
    <Slider
      label={tr('Jitter rotation')}
      min={0}
      max={45}
      step={1}
      precision={0}
      defaultValue={0}
      value={first.jitter.rotation}
      oninput={(rotation) => patch({ jitter: { rotation } }, 'jitter-rotation')}
      onchange={(rotation) => patch({ jitter: { rotation } }, 'jitter-rotation')}
    />
    <Slider
      label={tr('Jitter size')}
      min={0}
      max={0.6}
      step={0.01}
      precision={2}
      defaultValue={0}
      value={first.jitter.scale}
      oninput={(scale) => patch({ jitter: { scale } }, 'jitter-scale')}
      onchange={(scale) => patch({ jitter: { scale } }, 'jitter-scale')}
    />
    <div class="row">
      <span class="label">{tr('Seed {0}', first.jitter.seed)}</span>
      <IconButton
        icon={Shuffle}
        size="sm"
        label={tr('Shuffle letters')}
        onclick={() => patch({ jitter: { seed: Math.floor(Math.random() * 1_000_000) } })}
      />
    </div>
  </div>
</Panel>

{#snippet pattern()}
  {#if assets.length}
    <Select
      label={tr('Image pattern')}
      value={first.fill.type === 'pattern' ? first.fill.assetId : ''}
      options={[
        ...(first.fill.type === 'pattern' ? [] : [{ value: '', label: 'Choose an image…' }]),
        ...assetOptions,
      ]}
      onchange={setPattern}
    />
    {#if first.fill.type === 'pattern'}
      {@const fill = first.fill}
      <NumberField
        label={tr('Tile width')}
        {unit}
        {precision}
        min={0.5}
        step={1}
        value={show(fill.size)}
        onchange={(v) => patch({ fill: { ...fill, size: Math.max(0.5, mm(v)) } })}
      />
    {/if}
  {:else}
    <p class="note">{tr('Import an image to use it as a pattern.')}</p>
  {/if}
{/snippet}

<Panel title={tr('Fill and outlines')}>
  <div class="stack">
    {#if pageId}
      <FillPicker
        {pageId}
        targets={ids.map((id) => ({ kind: 'element' as const, id }))}
        fill={first.fill}
        kinds={['color', 'gradient', 'image']}
        imageTab={pattern}
      />
    {/if}

    {#each first.outlines as outline, i (i)}
      <div class="outline">
        <div class="outline-head">
          <span>{tr('Outline {0}{1}', i + 1, i === 0 ? ` ${tr('(inner)')}` : '')}</span>
          <IconButton
            icon={Trash2}
            label={tr('Remove outline {0}', i + 1)}
            onclick={() => setOutlines(first.outlines.filter((_, j) => j !== i))}
          />
        </div>
        <div class="grid">
          <ColorPicker
            label={tr('Color')}
            value={outline.color}
            onchange={(color) => patchOutline(i, { color }, `outline-color-${i}`)}
          />
          <NumberField
            label={tr('Width')}
            {unit}
            {precision}
            min={0}
            step={0.1}
            value={show(outline.width)}
            onchange={(v) => patchOutline(i, { width: Math.max(0, mm(v)) })}
          />
        </div>
      </div>
    {/each}
    {#if first.outlines.length < 3}
      <Button
        size="sm"
        icon={Plus}
        onclick={() =>
          setOutlines([
            ...first.outlines,
            { color: OUTLINE_COLORS[first.outlines.length] ?? '#17161c', width: 0.8 },
          ])}
      >
        {tr('Add outline')}
      </Button>
    {/if}
  </div>
</Panel>

<Panel title={tr('Depth and shadow')}>
  <div class="stack">
    <Toggle
      label={tr('Extrude')}
      checked={first.extrude !== null}
      onchange={(on) => patch({ extrude: on ? {} : null })}
    />
    {#if first.extrude}
      {@const extrude = first.extrude}
      <ColorPicker
        label={tr('Depth color')}
        value={extrude.color}
        onchange={(color) => patch({ extrude: { color } }, 'extrude-color')}
      />
      <div class="grid">
        <NumberField
          label={tr('Depth')}
          {unit}
          {precision}
          min={0}
          step={0.5}
          value={show(extrude.depth)}
          onchange={(v) => patch({ extrude: { depth: Math.max(0, mm(v)) } })}
        />
        <NumberField
          label={tr('Direction')}
          unit="°"
          min={0}
          max={360}
          step={15}
          precision={0}
          value={extrude.angle}
          onchange={(angle) => patch({ extrude: { angle } })}
        />
      </div>
    {/if}
    <Toggle
      label={tr('Drop shadow')}
      checked={first.shadow !== null}
      onchange={(on) => patch({ shadow: on ? {} : null })}
    />
    {#if first.shadow}
      {@const shadow = first.shadow}
      <ColorPicker
        label={tr('Shadow color')}
        value={shadow.color}
        onchange={(color) => patch({ shadow: { color } }, 'shadow-color')}
      />
      <Slider
        label={tr('Shadow opacity')}
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={shadow.opacity}
        oninput={(opacity) => patch({ shadow: { opacity } }, 'shadow-opacity')}
        onchange={(opacity) => patch({ shadow: { opacity } }, 'shadow-opacity')}
      />
      <div class="grid three">
        <NumberField
          label={tr('Blur')}
          {unit}
          {precision}
          min={0}
          value={show(shadow.blur)}
          onchange={(v) => patch({ shadow: { blur: Math.max(0, mm(v)) } })}
        />
        <NumberField
          label={tr('Offset X')}
          {unit}
          {precision}
          value={show(shadow.offsetX)}
          onchange={(v) => patch({ shadow: { offsetX: mm(v) } })}
        />
        <NumberField
          label={tr('Offset Y')}
          {unit}
          {precision}
          value={show(shadow.offsetY)}
          onchange={(v) => patch({ shadow: { offsetY: mm(v) } })}
        />
      </div>
    {/if}
  </div>
</Panel>

<FontManager bind:open={fontsOpen} />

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
    align-items: end;
  }
  .grid.three {
    grid-template-columns: 1fr 1fr 1fr;
  }
  .grid :global(.field),
  .grid :global(.box) {
    width: 100%;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .label,
  .field span {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .field textarea {
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font-size: var(--text-md);
    resize: vertical;
  }
  .field textarea:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .outline {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-bottom: var(--space-3);
    border-bottom: 1px solid var(--color-border);
  }
  .outline-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--color-text-muted);
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
</style>
