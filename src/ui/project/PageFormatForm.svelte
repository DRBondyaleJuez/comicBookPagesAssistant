<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import {
    PAGE_PRESETS,
    checkSettings,
    defaultPadding,
    fromMm,
    settingsFromPreset,
    toMm,
    type PagePreset,
    type ProjectSettings,
    type Unit,
  } from '@core/model';
  import { NumberField, Select } from '../components';

  /** Edits page format settings. Lengths are shown in the chosen unit and stored in mm. */
  let { settings = $bindable() }: { settings: ProjectSettings } = $props();

  const unitOptions: { value: Unit; label: string }[] = [
    { value: 'mm', label: 'Millimetres' },
    { value: 'in', label: 'Inches' },
    { value: 'px', label: 'Pixels' },
  ];
  const precision = $derived(settings.unit === 'px' ? 0 : settings.unit === 'in' ? 3 : 1);
  const step = $derived(settings.unit === 'px' ? 10 : settings.unit === 'in' ? 0.125 : 1);
  const issues = $derived(checkSettings(settings));
  const issueFor = (field: string) => issues.find((i) => i.field === field)?.message;

  const show = (mm: number) => Number(fromMm(mm, settings.unit, settings.dpi).toFixed(precision));
  const mm = (v: number) => toMm(v, settings.unit, settings.dpi);

  function choosePreset(preset: PagePreset) {
    settings = settingsFromPreset(preset);
  }

  function setSize(key: 'width' | 'height', value: number) {
    const next = { ...settings, [key]: mm(value) };
    delete next.presetId;
    settings = next;
  }

  function setPadding(sides: ('top' | 'bottom' | 'left' | 'right')[], value: number) {
    const padding = { ...settings.padding };
    for (const s of sides) padding[s] = mm(value);
    settings = { ...settings, padding };
  }

  function resetPadding() {
    settings = { ...settings, padding: defaultPadding(settings.width, settings.height) };
  }
</script>

<div class="form">
  <fieldset>
    <legend>{tr('Size preset')}</legend>
    <div class="presets">
      {#each PAGE_PRESETS as preset (preset.id)}
        {@const ratio = preset.width / preset.height}
        <button
          type="button"
          class="preset"
          class:selected={settings.presetId === preset.id}
          aria-pressed={settings.presetId === preset.id}
          onclick={() => choosePreset(preset)}
        >
          <span class="shape" style:aspect-ratio={ratio} style:height="28px"></span>
          <span class="pname">{tx(preset.name)}</span>
          <span class="pdesc">{tx(preset.description)}</span>
        </button>
      {/each}
    </div>
  </fieldset>

  <div class="grid">
    <Select label={tr('Units')} bind:value={settings.unit} options={unitOptions} />
    <NumberField
      label={tr('Resolution')}
      unit="DPI"
      value={settings.dpi}
      min={36}
      max={1200}
      step={50}
      precision={0}
      width="100%"
      onchange={(v) => (settings = { ...settings, dpi: Math.round(v) })}
    />
    <NumberField
      label={tr('Width')}
      unit={settings.unit}
      value={show(settings.width)}
      min={0.01}
      {step}
      {precision}
      width="100%"
      onchange={(v) => setSize('width', v)}
    />
    <NumberField
      label={tr('Height')}
      unit={settings.unit}
      value={show(settings.height)}
      min={0.01}
      {step}
      {precision}
      width="100%"
      onchange={(v) => setSize('height', v)}
    />
    <NumberField
      label={tr('Bleed')}
      unit={settings.unit}
      value={show(settings.bleed)}
      min={0}
      {step}
      {precision}
      width="100%"
      onchange={(v) => (settings = { ...settings, bleed: mm(v) })}
    />
    <NumberField
      label={tr('Gutter')}
      unit={settings.unit}
      value={show(settings.defaultGutter)}
      min={0}
      {step}
      {precision}
      width="100%"
      onchange={(v) => (settings = { ...settings, defaultGutter: mm(v) })}
    />
  </div>

  <fieldset>
    <legend>
      {tr('Permanent padding')} <span class="hint">{tr('(same on every page)')}</span>
      <button type="button" class="link" onclick={resetPadding}>{tr('Reset')}</button>
    </legend>
    <div class="grid four">
      <NumberField
        label={tr('Top')}
        unit={settings.unit}
        value={show(settings.padding.top)}
        min={0}
        {step}
        {precision}
        width="100%"
        onchange={(v) => setPadding(['top'], v)}
      />
      <NumberField
        label={tr('Bottom')}
        unit={settings.unit}
        value={show(settings.padding.bottom)}
        min={0}
        {step}
        {precision}
        width="100%"
        onchange={(v) => setPadding(['bottom'], v)}
      />
      <NumberField
        label={tr('Left')}
        unit={settings.unit}
        value={show(settings.padding.left)}
        min={0}
        {step}
        {precision}
        width="100%"
        onchange={(v) => setPadding(['left'], v)}
      />
      <NumberField
        label={tr('Right')}
        unit={settings.unit}
        value={show(settings.padding.right)}
        min={0}
        {step}
        {precision}
        width="100%"
        onchange={(v) => setPadding(['right'], v)}
      />
    </div>
  </fieldset>

  {#if issues.length > 0}
    <ul class="issues" role="alert">
      {#each issues as issue (issue.message)}<li>{issue.message}</li>{/each}
    </ul>
  {/if}
  {#if issueFor('dpi') === undefined && settings.dpi < 300 && settings.unit !== 'px'}
    <p class="note">{tr('Print usually needs 300 DPI or more.')}</p>
  {/if}
</div>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  legend {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    margin-bottom: var(--space-4);
    padding: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  .hint {
    font-weight: var(--weight-regular);
    color: var(--color-text-subtle);
  }
  .link {
    margin-left: auto;
    border: 0;
    background: none;
    color: var(--color-accent);
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .presets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
    gap: var(--space-3);
  }
  .preset {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    text-align: left;
    cursor: pointer;
    transition:
      border-color var(--duration-fast),
      background-color var(--duration-fast);
  }
  .preset:hover {
    border-color: var(--color-border-strong);
  }
  .preset.selected {
    border-color: var(--color-accent);
    background: var(--color-accent-soft);
  }
  .shape {
    display: block;
    border-radius: 2px;
    background: var(--color-paper);
    box-shadow: inset 0 0 0 1px var(--color-border-strong);
  }
  .pname {
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  .pdesc {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    line-height: 1.3;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-5);
  }
  .grid.four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .issues {
    margin: 0;
    padding: var(--space-4) var(--space-5) var(--space-4) var(--space-8);
    border-radius: var(--radius-md);
    background: var(--color-danger-soft);
    color: var(--color-danger);
    font-size: var(--text-sm);
  }
  .note {
    font-size: var(--text-sm);
    color: var(--color-warning);
  }
</style>
