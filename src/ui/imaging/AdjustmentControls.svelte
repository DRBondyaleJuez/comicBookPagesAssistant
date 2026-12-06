<script lang="ts">
  import { adjustmentDef, numParam, type ParamValue } from '@core/imaging';
  import type { Adjustment } from '@core/model';
  import { ColorPicker, Select, Slider, Toggle } from '../components';
  import ColorKeysEditor from './ColorKeysEditor.svelte';
  import type { Picking } from './picking';

  interface Props {
    adjustment: Adjustment;
    picking: Picking | null;
    onchange: (params: Record<string, ParamValue>) => void;
    onpick: (picking: Picking | null) => void;
  }

  let { adjustment, picking, onchange, onpick }: Props = $props();

  const def = $derived(adjustmentDef(adjustment.type));
</script>

<div class="controls">
  {#each def?.params ?? [] as spec (spec.key)}
    {#if spec.kind === 'number'}
      <Slider
        label={spec.label}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        unit={spec.unit}
        precision={spec.step < 1 ? (spec.step < 0.1 ? 2 : 1) : 0}
        defaultValue={spec.default}
        value={numParam(adjustment, spec.key)}
        oninput={(v) => onchange({ [spec.key]: v })}
        onchange={(v) => onchange({ [spec.key]: v })}
      />
    {:else if spec.kind === 'choice'}
      <Select
        label={spec.label}
        value={String(adjustment.params[spec.key] ?? spec.default)}
        options={spec.options}
        onchange={(v) => onchange({ [spec.key]: v })}
      />
    {:else if spec.kind === 'color'}
      <ColorPicker
        label={spec.label}
        value={String(adjustment.params[spec.key] ?? spec.default)}
        onchange={(v) => onchange({ [spec.key]: v })}
      />
    {:else if spec.kind === 'boolean'}
      <Toggle
        label={spec.label}
        checked={adjustment.params[spec.key] === undefined ? spec.default : !!adjustment.params[spec.key]}
        onchange={(v) => onchange({ [spec.key]: v })}
      />
    {:else if spec.kind === 'keys'}
      <ColorKeysEditor
        {adjustment}
        max={spec.max}
        {picking}
        {onpick}
        onchange={(keys) => onchange({ [spec.key]: keys })}
      />
    {/if}
  {:else}
    <p class="empty">No settings.</p>
  {/each}
</div>

<style>
  .controls {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .empty {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
</style>
