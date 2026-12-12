<script lang="ts" generics="T extends string">
  import { tx } from '@ui/i18n';
  interface Option {
    value: T;
    label: string;
    disabled?: boolean;
    /** The label is a name the user typed: never translated. */
    raw?: boolean;
  }
  interface Props {
    value: T;
    options: Option[];
    label: string;
    hideLabel?: boolean;
    disabled?: boolean;
    width?: string;
    onchange?: (value: T) => void;
  }
  let {
    value = $bindable(),
    options,
    label: labelText,
    hideLabel = false,
    disabled = false,
    width = '100%',
    onchange,
  }: Props = $props();
  const label = $derived(tx(labelText));
  const id = $props.id();
</script>

<div class="field" style:--w={width}>
  <label for={id} class:visually-hidden={hideLabel}>{label}</label>
  <select {id} bind:value {disabled} onchange={() => onchange?.(value)}>
    {#each options as opt (opt.value)}
      <option value={opt.value} disabled={opt.disabled}>{opt.raw ? opt.label : tx(opt.label)}</option>
    {/each}
  </select>
</div>

<style>
  .field {
    display: inline-flex;
    flex-direction: column;
    gap: var(--space-2);
    width: var(--w);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  select {
    appearance: none;
    height: var(--control-h-md);
    padding: 0 var(--space-8) 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2)
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' fill='none' stroke='%23999' stroke-width='1.6'%3E%3Cpath d='M1 1l4 4 4-4'/%3E%3C/svg%3E")
      no-repeat right 10px center;
    color: var(--color-text);
    font-size: var(--text-md);
    cursor: pointer;
  }
  select:hover {
    border-color: var(--color-border-strong);
  }
  select:focus-visible {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
  }
  select:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  option {
    background: var(--color-surface);
    color: var(--color-text);
  }
</style>
