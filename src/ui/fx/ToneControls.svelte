<script lang="ts">
  import { tr } from '@ui/i18n';
  import type { Tone } from '@core/model';
  import { ColorPicker, NumberField, Select, Slider, Toggle } from '../components';

  let {
    tone,
    onchange,
  }: {
    tone: Tone;
    /** A changed tone; `merge` groups slider drags into one undo step. */
    onchange: (tone: Tone, merge?: string) => void;
  } = $props();

  const set = (change: Partial<Tone>, merge?: string) => onchange({ ...tone, ...change }, merge);
  const PAPER = '#ffffff';
</script>

<div class="stack">
  <Select
    label={tr('Screen')}
    value={tone.pattern}
    options={[
      { value: 'dots', label: tr('Dots') },
      { value: 'lines', label: tr('Lines') },
      { value: 'noise', label: tr('Noise (grit)') },
    ]}
    onchange={(pattern) => set({ pattern })}
  />
  <Slider
    label={tr('Tone value')}
    min={0}
    max={100}
    step={1}
    precision={0}
    unit="%"
    value={Math.round(tone.value * 100)}
    oninput={(v) => set({ value: v / 100 }, 'tone-value')}
    onchange={(v) => set({ value: v / 100 }, 'tone-value')}
  />
  <div class="grid">
    <NumberField
      label={tr('Ruling')}
      unit="lpi"
      min={5}
      max={150}
      step={5}
      precision={0}
      width="100%"
      value={tone.lpi}
      onchange={(lpi) => set({ lpi: Math.min(150, Math.max(5, lpi)) })}
    />
    {#if tone.pattern !== 'noise'}
      <NumberField
        label={tr('Screen angle')}
        unit="°"
        min={-90}
        max={90}
        step={15}
        precision={0}
        width="100%"
        value={tone.angle}
        onchange={(angle) => set({ angle })}
      />
    {/if}
  </div>
  <ColorPicker label={tr('Ink color')} value={tone.color} onchange={(color) => set({ color }, 'tone-ink')} />
  <Toggle
    label={tr('Paper behind the screen')}
    checked={tone.background !== null}
    onchange={(on) => set({ background: on ? PAPER : null })}
  />
  {#if tone.background !== null}
    <ColorPicker
      label={tr('Paper color')}
      value={tone.background}
      onchange={(background) => set({ background }, 'tone-paper')}
    />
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
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
</style>
