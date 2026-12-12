<script lang="ts" generics="T extends { offset: number }">
  import type { Snippet } from 'svelte';
  import { tr } from '@ui/i18n';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { MAX_STOPS, MIN_STOPS, insertStop, moveStop, removeStop, reverseStops } from '@core/fill';
  import { IconButton, NumberField } from '../components';
  import StopBar from './StopBar.svelte';

  interface Props {
    stops: readonly T[];
    background: string;
    label: string;
    colorOf: (stop: T) => string;
    describe: (stop: T) => string;
    /** The stop that fits at an offset, for new ones. */
    sample: (offset: number) => T;
    onchange: (stops: T[], merge?: string) => void;
    /** Extra buttons next to Reverse. */
    tools?: Snippet;
    /** The value of the selected stop (its color or its opacity). */
    value: Snippet<[stop: T, index: number, set: (stop: T) => void]>;
  }
  let { stops, background, label, colorOf, describe, sample, onchange, tools, value }: Props = $props();

  let picked = $state(0);
  const selected = $derived(Math.min(picked, stops.length - 1));
  const stop = $derived(stops[selected]!);

  /** Adds a stop halfway to the next one (or the previous, from the last stop). */
  function add() {
    const other = stops[selected + 1] ?? stops[selected - 1]!;
    const next = insertStop(stops, sample((stop.offset + other.offset) / 2));
    if (!next) return;
    picked = next.index;
    onchange(next.stops);
  }
  function remove() {
    const next = removeStop(stops, selected);
    if (!next) return;
    picked = Math.min(selected, next.length - 1);
    onchange(next);
  }
</script>

<div>
  <StopBar
    {stops}
    bind:selected={() => selected, (i) => (picked = i)}
    {background}
    {label}
    {colorOf}
    {describe}
    {sample}
    {onchange}
  />
  <div class="tools">
    <IconButton
      icon={Plus}
      size="sm"
      label={tr('Add stop')}
      disabled={stops.length >= MAX_STOPS}
      onclick={add}
    />
    <IconButton
      icon={Trash2}
      size="sm"
      label={tr('Remove stop')}
      disabled={stops.length <= MIN_STOPS}
      onclick={remove}
    />
    <span class="spacer"></span>
    <IconButton
      icon={ArrowLeftRight}
      size="sm"
      label={tr('Reverse gradient')}
      onclick={() => {
        picked = stops.length - 1 - selected;
        onchange(reverseStops(stops));
      }}
    />
    {@render tools?.()}
  </div>
</div>
{@render value(stop, selected, (next) =>
  onchange(
    stops.map((s, i) => (i === selected ? next : s)),
    `stop-value-${selected}`,
  ),
)}
<NumberField
  label={tr('Stop position')}
  unit="%"
  min={0}
  max={100}
  step={5}
  precision={0}
  value={Math.round(stop.offset * 100)}
  onchange={(v) => {
    const next = moveStop(stops, selected, v / 100);
    picked = next.index;
    onchange(next.stops);
  }}
/>

<style>
  .tools {
    display: flex;
    gap: var(--space-2);
  }
  .spacer {
    flex: 1;
  }
</style>
