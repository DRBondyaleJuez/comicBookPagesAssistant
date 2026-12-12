<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import {
    adjustmentDef,
    createAdjustment,
    numParam,
    paramVisible,
    SELECTIVE_COLOR_PRESETS,
    strParam,
    type ParamValue,
  } from '@core/imaging';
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
  const specs = $derived((def?.params ?? []).filter((spec) => paramVisible(adjustment, spec)));
  const presets = $derived(SELECTIVE_COLOR_PRESETS.filter((p) => p.type === adjustment.type));
  const presetOptions = $derived([
    { value: '', label: 'Choose a preset…' },
    ...presets.map((p) => ({ value: p.id, label: p.label })),
  ]);

  function applyPreset(id: string) {
    const preset = presets.find((p) => p.id === id);
    // Start from the defaults so nothing from earlier settings lingers.
    if (preset) onchange(createAdjustment(preset.type, preset.params).params);
  }
</script>

<div class="controls">
  {#if presets.length}
    {#key adjustment.params}
      <Select label={tr('Preset')} value="" options={presetOptions} onchange={applyPreset} />
    {/key}
  {/if}
  {#each specs as spec (spec.key)}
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
        value={strParam(adjustment, spec.key)}
        options={spec.options}
        onchange={(v) => onchange({ [spec.key]: v })}
      />
    {:else if spec.kind === 'color'}
      {@const armed =
        picking?.adjustmentId === adjustment.id && picking.action === 'param' && picking.key === spec.key}
      <ColorPicker
        label={spec.label}
        value={strParam(adjustment, spec.key)}
        onchange={(v) => onchange({ [spec.key]: v })}
        picking={armed}
        pickLabel={tr('Pick the {0} from the image', tx(spec.label).toLowerCase())}
        onpick={() => onpick(armed ? null : { adjustmentId: adjustment.id, action: 'param', key: spec.key })}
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
    <p class="empty">{tr('No settings.')}</p>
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
