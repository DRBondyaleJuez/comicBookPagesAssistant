<script lang="ts">
  import { tr } from '@ui/i18n';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import Pipette from '@lucide/svelte/icons/pipette';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { untrack } from 'svelte';
  import { colorKeys, type ColorKey, type ParamValue } from '@core/imaging';
  import type { Adjustment } from '@core/model';
  import { Button, IconButton, Select, Slider } from '../components';
  import type { Picking } from './picking';

  interface Props {
    adjustment: Adjustment;
    max: number;
    picking: Picking | null;
    onchange: (keys: ParamValue) => void;
    onpick: (picking: Picking | null) => void;
  }

  let { adjustment, max, picking, onchange, onpick }: Props = $props();

  const keys = $derived(colorKeys(adjustment));
  let selected = $state(0);
  const index = $derived(Math.min(selected, keys.length - 1));
  const current = $derived(index >= 0 ? keys[index] : undefined);
  const mine = $derived(picking?.adjustmentId === adjustment.id ? picking : null);

  // A newly added key becomes the selected one.
  let count = untrack(() => keys.length);
  $effect(() => {
    if (keys.length > count) selected = keys.length - 1;
    count = keys.length;
  });

  function write(list: ColorKey[]) {
    onchange(list as unknown as ParamValue);
  }
  function update(patch: Partial<ColorKey>) {
    write(keys.map((k, i) => (i === index ? { ...k, ...patch } : k)));
  }
  function remove(i: number) {
    write(keys.filter((_, j) => j !== i));
    if (mine) onpick(null);
  }
  function toggle(p: Picking) {
    const same =
      mine && mine.action === p.action && (p.action === 'add' || ('index' in mine && mine.index === index));
    onpick(same ? null : p);
  }
</script>

<div class="keys">
  <div class="head">
    <span class="label">{tr('Key colors')}</span>
    <span class="count">{keys.length} / {max}</span>
  </div>
  <div class="swatches" role="listbox" aria-label={tr('Key colors')}>
    {#each keys as k, i (i)}
      <button
        type="button"
        role="option"
        class="swatch"
        class:on={i === index}
        aria-selected={i === index}
        aria-label={tr('Key {0}: {1}', i + 1, k.color)}
        style:--swatch={k.color}
        onclick={() => (selected = i)}
      ></button>
    {/each}
    {#if keys.length < max}
      <Button
        icon={mine?.action === 'add' ? Pipette : Plus}
        size="sm"
        variant={mine?.action === 'add' ? 'primary' : 'secondary'}
        aria-pressed={mine?.action === 'add'}
        onclick={() => toggle({ adjustmentId: adjustment.id, action: 'add' })}
      >
        {mine?.action === 'add' ? tr('Click the image…') : tr('Pick a color')}
      </Button>
    {/if}
  </div>

  {#if current}
    <div class="key">
      <div class="row">
        <span class="hex">{current.color}</span>
        <IconButton
          icon={Pipette}
          size="sm"
          label={tr("Pick this key's color from the image")}
          active={mine?.action === 'color'}
          onclick={() => toggle({ adjustmentId: adjustment.id, action: 'color', index })}
        />
        <IconButton icon={Trash2} size="sm" label={tr('Remove key')} onclick={() => remove(index)} />
      </div>
      <Slider
        label={tr('Tolerance')}
        min={0}
        max={100}
        step={1}
        defaultValue={12}
        value={current.tolerance}
        oninput={(tolerance) => update({ tolerance })}
        onchange={(tolerance) => update({ tolerance })}
      />
      <Slider
        label={tr('Softness')}
        min={0}
        max={100}
        step={1}
        defaultValue={8}
        value={current.softness}
        oninput={(softness) => update({ softness })}
        onchange={(softness) => update({ softness })}
      />
      <Select
        label={tr('Where')}
        value={current.mode}
        options={[
          { value: 'global', label: tr('Everywhere (global)') },
          { value: 'contiguous', label: tr('Connected areas (contiguous)') },
        ]}
        onchange={(mode) => update({ mode })}
      />
      {#if current.mode === 'contiguous'}
        <div class="row">
          <span class="note">
            {current.seeds.length / 2}
            {current.seeds.length === 2 ? tr('seed point') : tr('seed points')}
          </span>
          <Button
            icon={Crosshair}
            size="sm"
            variant={mine?.action === 'seed' ? 'primary' : 'secondary'}
            aria-pressed={mine?.action === 'seed'}
            onclick={() => toggle({ adjustmentId: adjustment.id, action: 'seed', index })}
          >
            {mine?.action === 'seed' ? tr('Click the image…') : tr('Add seed')}
          </Button>
          {#if current.seeds.length}
            <Button size="sm" variant="ghost" onclick={() => update({ seeds: [] })}>{tr('Clear')}</Button>
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    <p class="note">{tr('Pick a color on the image to make it transparent.')}</p>
  {/if}
</div>

<style>
  .keys {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .head,
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .label,
  .hex {
    flex: 1;
  }
  .label,
  .count,
  .note {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .note {
    margin: 0;
    flex: 1;
  }
  .hex {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  .swatch {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 2px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--swatch);
    cursor: pointer;
  }
  .swatch.on {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-accent-soft);
  }
  .key {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
</style>
