<script lang="ts">
  import { tr } from '@ui/i18n';
  import type { Gradient } from '@core/model';
  import { NumberField, Slider } from '../components';
  import AngleDial from './AngleDial.svelte';

  type Placement = Pick<Gradient, 'kind' | 'angle' | 'center' | 'radius'>;
  interface Props {
    gradient: Placement;
    /** Whether the center and radius can be dragged on the page. */
    handles?: boolean;
    onchange: (change: Partial<Placement>, merge?: string) => void;
  }
  let { gradient, handles = false, onchange: set }: Props = $props();
</script>

{#if gradient.kind === 'linear'}
  <AngleDial value={gradient.angle} onchange={(angle, merge) => set({ angle }, merge)} />
{:else}
  <div class="grid">
    <NumberField
      label={tr('Center X')}
      unit="%"
      min={-100}
      max={200}
      step={5}
      precision={0}
      width="100%"
      value={Math.round(gradient.center.x * 100)}
      onchange={(x) => set({ center: { ...gradient.center, x: x / 100 } })}
    />
    <NumberField
      label={tr('Center Y')}
      unit="%"
      min={-100}
      max={200}
      step={5}
      precision={0}
      width="100%"
      value={Math.round(gradient.center.y * 100)}
      onchange={(y) => set({ center: { ...gradient.center, y: y / 100 } })}
    />
  </div>
  <Slider
    label={tr('Gradient radius')}
    unit="%"
    min={1}
    max={200}
    step={1}
    defaultValue={100}
    value={Math.round(gradient.radius * 100)}
    oninput={(v) => set({ radius: v / 100 }, 'gradient-radius')}
    onchange={(v) => set({ radius: v / 100 }, 'gradient-radius')}
  />
  {#if handles}
    <p class="hint">{tr('Drag the center and the circle’s dot on the page to place the gradient.')}</p>
  {/if}
{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--color-text-muted);
  }
</style>
