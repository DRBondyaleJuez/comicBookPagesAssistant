<script lang="ts">
  import { tr } from '@ui/i18n';
  import { NumberField } from '../components';
  import { dragKey } from './dragKey';

  interface Props {
    /** Degrees, 0 = left to right, clockwise. */
    value: number;
    onchange: (angle: number, merge?: string) => void;
  }
  let { value, onchange }: Props = $props();

  let dial: HTMLDivElement | undefined = $state();
  let merge: string | null = null;
  const norm = (v: number) => ((Math.round(v) % 360) + 360) % 360;
  const shown = $derived(norm(value));

  function point(e: PointerEvent) {
    const box = dial!.getBoundingClientRect();
    const a = Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2);
    const degrees = (a * 180) / Math.PI;
    // Shift turns in steps of 15°.
    onchange(norm(e.shiftKey ? Math.round(degrees / 15) * 15 : degrees), merge!);
  }

  function onkeydown(e: KeyboardEvent) {
    const step = e.shiftKey ? 15 : 1;
    const turn =
      e.key === 'ArrowRight' || e.key === 'ArrowUp'
        ? step
        : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? -step
          : 0;
    if (!turn) return;
    e.preventDefault();
    e.stopPropagation();
    onchange(norm(value + turn), 'angle-key');
  }
</script>

<div class="row">
  <div
    class="dial"
    bind:this={dial}
    role="slider"
    tabindex="0"
    aria-label={tr('Direction')}
    aria-valuemin={0}
    aria-valuemax={359}
    aria-valuenow={shown}
    aria-valuetext="{shown}°"
    onpointerdown={(e) => {
      if (e.button !== 0) return;
      merge = dragKey('angle');
      dial!.setPointerCapture(e.pointerId);
      point(e);
    }}
    onpointermove={(e) => merge && point(e)}
    onpointerup={() => (merge = null)}
    onpointercancel={() => (merge = null)}
    {onkeydown}
  >
    <span class="needle" style:transform="rotate({value}deg)"></span>
  </div>
  <NumberField
    label={tr('Angle')}
    unit="°"
    min={-360}
    max={360}
    step={15}
    precision={0}
    value={shown}
    onchange={(v) => onchange(norm(v))}
  />
</div>

<style>
  .row {
    display: flex;
    align-items: end;
    gap: var(--space-5);
  }
  .dial {
    position: relative;
    flex: none;
    width: 44px;
    height: 44px;
    border: 1px solid var(--color-border-strong);
    border-radius: 50%;
    background: var(--color-surface-2);
    cursor: grab;
    touch-action: none;
  }
  .dial:focus-visible {
    outline: var(--focus-width) solid var(--color-focus);
    outline-offset: 2px;
  }
  .needle {
    position: absolute;
    top: calc(50% - 1px);
    left: 50%;
    width: 18px;
    height: 2px;
    border-radius: var(--radius-full);
    background: var(--color-accent);
    transform-origin: 0 50%;
  }
  .needle::after {
    content: '';
    position: absolute;
    top: -3px;
    right: -3px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-accent);
  }
</style>
