<script lang="ts">
  import { tr } from '@ui/i18n';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import { panelUnder, updateElement, updateFx } from '@core/commands';
  import { computePanels } from '@core/layout';
  import { fromMm, toMm, type FxEffect, type FxElement } from '@core/model';
  import { Button, ColorPicker, NumberField, Panel, Select, Slider, Toggle } from '../components';
  import { BLEND_OPTIONS } from '../lib/blendModes';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  let { elements }: { elements: FxElement[] } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;
  const first = $derived(elements[0]!);
  const effect = $derived(first.effect);
  const ids = $derived(elements.map((e) => e.id));
  const key = $derived(ids.join());
  const pageId = $derived(editor.currentPageId);
  /** Settings apply to every selected effect of the same kind as the first. */
  const sameKind = $derived(elements.filter((e) => e.effect.kind === effect.kind));

  type Patch = Parameters<typeof updateFx.apply>[1]['patch'];
  function patch(p: Patch, merge?: string) {
    if (pageId) doc.run(updateFx, { pageId, ids, patch: p, merge: merge && `${merge}-${key}` });
  }
  function setEffect(change: Partial<FxEffect>) {
    if (!pageId) return;
    doc.transaction('Edit effect', (tx) => {
      for (const e of sameKind) {
        const next = { ...e.effect, ...change } as FxEffect;
        tx.run(updateFx, { pageId, ids: [e.id], patch: { effect: next } });
      }
    });
  }
  function setEffectMerged(change: Partial<FxEffect>, merge: string) {
    if (!pageId) return;
    for (const e of sameKind) {
      const next = { ...e.effect, ...change } as FxEffect;
      doc.run(updateFx, { pageId, ids: [e.id], patch: { effect: next }, merge: `${merge}-${e.id}` });
    }
  }
  function setOpacity(opacity: number) {
    if (pageId) doc.run(updateElement, { pageId, ids, patch: { opacity }, merge: `opacity-${key}` });
  }
  function shuffle() {
    setEffect({ seed: (effect.seed + 1) % 100000 });
  }
  function setClip(on: boolean) {
    if (!pageId) return;
    const page = doc.project.pages[pageId];
    if (!page) return;
    const panels = new Map(computePanels(page.layout, settings).map((s) => [s.id, s] as const));
    doc.transaction(on ? 'Clip effect to panel' : 'Unclip effect', (tx) => {
      for (const e of elements) {
        const panel = on ? panelUnder(panels, { x: e.x + e.width / 2, y: e.y + e.height / 2 }) : null;
        tx.run(updateFx, { pageId, ids: [e.id], patch: { clipPanelId: panel } });
      }
    });
  }

  const TITLES = { focus: 'Focus lines', speed: 'Speed lines', texture: 'Paper texture' } as const;
</script>

<Panel title={elements.length > 1 ? tr('{0} effects', elements.length) : TITLES[effect.kind]}>
  <div class="stack">
    {#if effect.kind === 'focus'}
      <div class="grid">
        <NumberField
          label={tr('Lines')}
          min={1}
          max={600}
          step={10}
          precision={0}
          width="100%"
          value={effect.count}
          onchange={(count) => setEffect({ count: Math.round(Math.min(600, Math.max(1, count))) })}
        />
        <NumberField
          label={tr('Thickness')}
          {unit}
          {precision}
          min={0.05}
          step={0.1}
          width="100%"
          value={show(effect.thickness)}
          onchange={(v) => setEffect({ thickness: Math.min(50, Math.max(0.05, mm(v))) })}
        />
      </div>
      <Slider
        label={tr('Clear center')}
        min={0}
        max={1.5}
        step={0.01}
        precision={2}
        value={effect.innerRadius}
        oninput={(innerRadius) => setEffectMerged({ innerRadius }, 'inner')}
        onchange={(innerRadius) => setEffectMerged({ innerRadius }, 'inner')}
      />
      <div class="grid">
        <Slider
          label={tr('Center X')}
          min={0}
          max={100}
          step={1}
          precision={0}
          unit="%"
          value={Math.round(effect.center.x * 100)}
          oninput={(v) => setEffectMerged({ center: { x: v / 100, y: effect.center.y } }, 'cx')}
          onchange={(v) => setEffectMerged({ center: { x: v / 100, y: effect.center.y } }, 'cx')}
        />
        <Slider
          label={tr('Center Y')}
          min={0}
          max={100}
          step={1}
          precision={0}
          unit="%"
          value={Math.round(effect.center.y * 100)}
          oninput={(v) => setEffectMerged({ center: { x: effect.center.x, y: v / 100 } }, 'cy')}
          onchange={(v) => setEffectMerged({ center: { x: effect.center.x, y: v / 100 } }, 'cy')}
        />
      </div>
    {:else if effect.kind === 'speed'}
      <div class="grid">
        <NumberField
          label={tr('Direction')}
          unit="°"
          min={-360}
          max={360}
          step={15}
          precision={0}
          width="100%"
          value={effect.angle}
          onchange={(angle) => setEffect({ angle })}
        />
        <NumberField
          label={tr('Lines')}
          min={1}
          max={600}
          step={10}
          precision={0}
          width="100%"
          value={effect.count}
          onchange={(count) => setEffect({ count: Math.round(Math.min(600, Math.max(1, count))) })}
        />
        <NumberField
          label={tr('Thickness')}
          {unit}
          {precision}
          min={0.05}
          step={0.1}
          width="100%"
          value={show(effect.thickness)}
          onchange={(v) => setEffect({ thickness: Math.min(50, Math.max(0.05, mm(v))) })}
        />
      </div>
      <Slider
        label={tr('Taper')}
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={effect.taper}
        oninput={(taper) => setEffectMerged({ taper }, 'taper')}
        onchange={(taper) => setEffectMerged({ taper }, 'taper')}
      />
      <Slider
        label={tr('Length')}
        min={0.05}
        max={1}
        step={0.01}
        precision={2}
        value={effect.length}
        oninput={(length) => setEffectMerged({ length }, 'length')}
        onchange={(length) => setEffectMerged({ length }, 'length')}
      />
    {:else}
      <div class="grid">
        <Select
          label={tr('Texture')}
          value={effect.texture}
          options={[
            { value: 'paper', label: tr('Paper') },
            { value: 'grain', label: tr('Grain') },
            { value: 'canvas', label: tr('Canvas') },
            { value: 'newsprint', label: tr('Newsprint') },
          ]}
          onchange={(texture) => setEffect({ texture })}
        />
        <NumberField
          label={tr('Tile size')}
          {unit}
          {precision}
          min={5}
          step={5}
          width="100%"
          value={show(effect.scale)}
          onchange={(v) => setEffect({ scale: Math.min(500, Math.max(5, mm(v))) })}
        />
      </div>
    {/if}
    {#if effect.kind !== 'texture'}
      <Slider
        label={tr('Variation')}
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={effect.variation}
        oninput={(variation) => setEffectMerged({ variation }, 'variation')}
        onchange={(variation) => setEffectMerged({ variation }, 'variation')}
      />
      <ColorPicker
        label={tr('Line color')}
        value={first.color}
        onchange={(color) => patch({ color }, 'color')}
      />
    {/if}
    <Button icon={Shuffle} size="sm" onclick={shuffle}>{tr('Shuffle')}</Button>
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
    <Toggle label={tr('Clip to panel')} checked={first.clipPanelId !== null} onchange={setClip} />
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
</style>
