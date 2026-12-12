<script lang="ts">
  import { tx } from '@ui/i18n';
  interface Props {
    checked?: boolean;
    label: string;
    /** Hide the visible label but keep it for screen readers. */
    hideLabel?: boolean;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
  }
  let {
    checked = $bindable(false),
    label: labelText,
    hideLabel = false,
    disabled = false,
    onchange,
  }: Props = $props();
  const label = $derived(tx(labelText));
</script>

<label class="toggle" class:disabled>
  <input
    type="checkbox"
    role="switch"
    bind:checked
    {disabled}
    onchange={() => onchange?.(checked)}
    class="visually-hidden"
  />
  <span class="track" aria-hidden="true"><span class="thumb"></span></span>
  <span class:visually-hidden={hideLabel}>{label}</span>
</label>

<style>
  .toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    cursor: pointer;
    font-size: var(--text-md);
    user-select: none;
  }
  .disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .track {
    position: relative;
    width: 30px;
    height: 17px;
    border-radius: var(--radius-full);
    background: var(--color-surface-3);
    border: 1px solid var(--color-border-strong);
    transition: background-color var(--duration-normal);
    flex: none;
  }
  .thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--color-text-muted);
    transition:
      transform var(--duration-normal) var(--ease-out),
      background-color var(--duration-normal);
  }
  input:checked + .track {
    background: var(--color-accent);
    border-color: var(--color-accent);
  }
  input:checked + .track .thumb {
    transform: translateX(13px);
    background: var(--color-text-on-accent);
  }
  input:focus-visible + .track {
    outline: 2px solid var(--color-focus);
    outline-offset: 2px;
  }
</style>
