<script lang="ts">
  import { formatNumber, tx } from '@ui/i18n';
  import { evaluateExpression } from '../lib/evaluate';

  interface Props {
    value: number;
    label: string;
    hideLabel?: boolean;
    unit?: string;
    min?: number;
    max?: number;
    step?: number;
    /** Decimal places shown when not editing. */
    precision?: number;
    disabled?: boolean;
    width?: string;
    onchange?: (value: number) => void;
  }

  let {
    value = $bindable(),
    label: labelText,
    hideLabel = false,
    unit,
    min = -Infinity,
    max = Infinity,
    step = 1,
    precision = 2,
    disabled = false,
    width = '88px',
    onchange,
  }: Props = $props();
  const label = $derived(tx(labelText));

  const id = $props.id();
  let draft = $state<string | null>(null);

  const display = $derived(draft ?? format(value));

  function format(v: number): string {
    if (!Number.isFinite(v)) return '';
    return formatNumber(v, precision);
  }

  function clamp(v: number) {
    return Math.min(max, Math.max(min, v));
  }

  function commit(next: number) {
    const v = clamp(next);
    if (v !== value) {
      value = v;
      onchange?.(v);
    }
  }

  function onblur() {
    if (draft !== null) {
      const parsed = evaluateExpression(draft);
      if (parsed !== null) commit(parsed);
    }
    draft = null;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      (e.currentTarget as HTMLInputElement).blur();
    } else if (e.key === 'Escape') {
      draft = null;
      (e.currentTarget as HTMLInputElement).blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const factor = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      const dir = e.key === 'ArrowUp' ? 1 : -1;
      commit(Number((value + dir * step * factor).toFixed(6)));
      draft = null;
    }
  }
</script>

<div class="field" class:disabled style:--w={width}>
  <label for={id} class:visually-hidden={hideLabel}>{label}</label>
  <div class="box">
    <input
      {id}
      type="text"
      inputmode="decimal"
      autocomplete="off"
      spellcheck="false"
      value={display}
      {disabled}
      oninput={(e) => (draft = e.currentTarget.value)}
      {onblur}
      {onkeydown}
      onfocus={(e) => e.currentTarget.select()}
    />
    {#if unit}<span class="unit">{unit}</span>{/if}
  </div>
</div>

<style>
  .field {
    display: inline-flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .disabled {
    opacity: 0.45;
  }
  .box {
    display: flex;
    align-items: center;
    width: var(--w);
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    transition: border-color var(--duration-fast);
  }
  .box:hover {
    border-color: var(--color-border-strong);
  }
  .box:focus-within {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
  }
  input {
    flex: 1;
    width: 0;
    min-width: 0;
    border: 0;
    background: transparent;
    font-size: var(--text-md);
    font-variant-numeric: tabular-nums;
    color: var(--color-text);
    outline: none;
  }
  .unit {
    color: var(--color-text-subtle);
    font-size: var(--text-xs);
    margin-left: var(--space-2);
  }
</style>
