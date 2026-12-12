<script lang="ts">
  import { tr } from '@ui/i18n';
  import { fromMm, toMm, type Shadow } from '@core/model';
  import { ColorPicker, NumberField, Slider, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';

  let {
    shadow,
    label = 'Drop shadow',
    defaults,
    onchange,
  }: {
    shadow: Shadow | null;
    label?: string;
    /** The shadow turned on by the toggle. */
    defaults: Shadow;
    /** The new shadow (null: none); `merge` groups slider drags into one undo step. */
    onchange: (shadow: Shadow | null, merge?: string) => void;
  } = $props();

  const doc = getDocumentContext();
  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;
  const set = (change: Partial<Shadow>, merge?: string) =>
    onchange({ ...(shadow ?? defaults), ...change }, merge);
</script>

<div class="stack">
  <Toggle {label} checked={shadow !== null} onchange={(on) => onchange(on ? { ...defaults } : null)} />
  {#if shadow}
    <ColorPicker
      label={tr('Shadow color')}
      value={shadow.color}
      onchange={(color) => set({ color }, 'shadow-color')}
    />
    <Slider
      label={tr('Shadow opacity')}
      min={0}
      max={1}
      step={0.01}
      precision={2}
      value={shadow.opacity}
      oninput={(opacity) => set({ opacity }, 'shadow-opacity')}
      onchange={(opacity) => set({ opacity }, 'shadow-opacity')}
    />
    <div class="grid">
      <NumberField
        label={tr('Blur')}
        {unit}
        {precision}
        min={0}
        width="100%"
        value={show(shadow.blur)}
        onchange={(v) => set({ blur: Math.max(0, mm(v)) })}
      />
      <NumberField
        label={tr('Offset X')}
        {unit}
        {precision}
        width="100%"
        value={show(shadow.offsetX)}
        onchange={(v) => set({ offsetX: mm(v) })}
      />
      <NumberField
        label={tr('Offset Y')}
        {unit}
        {precision}
        width="100%"
        value={show(shadow.offsetY)}
        onchange={(v) => set({ offsetY: mm(v) })}
      />
    </div>
  {/if}
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: var(--space-4);
  }
</style>
