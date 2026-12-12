<script lang="ts">
  import { tx } from '@ui/i18n';
  import NumberField from './NumberField.svelte';

  interface Props {
    value: number;
    label: string;
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    precision?: number;
    disabled?: boolean;
    /** Value restored on double-click. */
    defaultValue?: number;
    oninput?: (value: number) => void;
    onchange?: (value: number) => void;
  }

  let {
    value = $bindable(),
    label: labelText,
    min = 0,
    max = 100,
    step = 1,
    unit,
    precision = 0,
    disabled = false,
    defaultValue,
    oninput,
    onchange,
  }: Props = $props();
  const label = $derived(tx(labelText));

  const id = $props.id();
  const pct = $derived(((value - min) / (max - min)) * 100);
</script>

<div class="slider" class:disabled>
  <div class="head">
    <label for={id}>{label}</label>
    <NumberField
      bind:value
      {label}
      hideLabel
      {unit}
      {min}
      {max}
      {step}
      {precision}
      {disabled}
      width="64px"
      onchange={(v) => onchange?.(v)}
    />
  </div>
  <input
    {id}
    type="range"
    bind:value
    {min}
    {max}
    {step}
    {disabled}
    style:--pct="{pct}%"
    oninput={() => oninput?.(value)}
    onchange={() => onchange?.(value)}
    ondblclick={() => {
      if (defaultValue !== undefined) {
        value = defaultValue;
        onchange?.(value);
      }
    }}
  />
</div>

<style>
  .slider {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 160px;
  }
  .disabled {
    opacity: 0.45;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  input[type='range'] {
    appearance: none;
    width: 100%;
    height: 16px;
    margin: 0;
    background: transparent;
    cursor: pointer;
  }
  input[type='range']::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: var(--radius-full);
    background: linear-gradient(to right, var(--color-accent) var(--pct), var(--color-surface-3) var(--pct));
  }
  input[type='range']::-moz-range-track {
    height: 4px;
    border-radius: var(--radius-full);
    background: linear-gradient(to right, var(--color-accent) var(--pct), var(--color-surface-3) var(--pct));
  }
  input[type='range']::-webkit-slider-thumb {
    appearance: none;
    width: 14px;
    height: 14px;
    margin-top: -5px;
    border-radius: 50%;
    background: var(--color-text);
    border: 2px solid var(--color-accent);
    box-shadow: var(--shadow-sm);
  }
  input[type='range']::-moz-range-thumb {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--color-text);
    border: 2px solid var(--color-accent);
  }
</style>
