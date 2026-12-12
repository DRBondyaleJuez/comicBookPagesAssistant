<script lang="ts" generics="T extends { offset: number }">
  import { tr } from '@ui/i18n';
  import { MAX_STOPS, moveStop, removeStop, insertStop } from '@core/fill';
  import { dragKey } from './dragKey';

  interface Props {
    stops: readonly T[];
    /** The selected stop. */
    selected: number;
    /** CSS background of the whole bar. */
    background: string;
    label: string;
    /** CSS color shown in a stop's handle. */
    colorOf: (stop: T) => string;
    /** What a stop is, for screen readers ("#ff0000", "40 %"). */
    describe: (stop: T) => string;
    /** The stop that fits at an offset (a click on the bar adds it). */
    sample: (offset: number) => T;
    onchange: (stops: T[], merge?: string) => void;
  }
  let {
    stops,
    selected = $bindable(),
    background,
    label,
    colorOf,
    describe,
    sample,
    onchange,
  }: Props = $props();

  let bar: HTMLDivElement | undefined = $state();
  /** The drag in progress, measured from the stops it started with. */
  let drag: { stops: readonly T[]; index: number; merge: string; pointerId: number } | null = null;

  function offsetAt(clientX: number) {
    const box = bar!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  }

  function move(index: number, offset: number, from: readonly T[], merge?: string) {
    const next = moveStop(from, index, offset);
    selected = next.index;
    onchange(next.stops, merge);
    return next;
  }

  function grab(e: PointerEvent, index: number) {
    if (e.button !== 0) return;
    e.stopPropagation();
    selected = index;
    drag = { stops, index, merge: dragKey('stop'), pointerId: e.pointerId };
    bar!.setPointerCapture(e.pointerId);
  }

  function addAt(e: PointerEvent) {
    if (e.button !== 0) return;
    const added = insertStop(stops, sample(offsetAt(e.clientX)));
    if (!added) return;
    // Pressing the bar adds a stop and keeps hold of it.
    const merge = dragKey('stop');
    selected = added.index;
    onchange(added.stops, merge);
    drag = { stops: added.stops, index: added.index, merge, pointerId: e.pointerId };
    bar!.setPointerCapture(e.pointerId);
  }

  function onpointermove(e: PointerEvent) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    move(drag.index, offsetAt(e.clientX), drag.stops, drag.merge);
  }

  function onkeydown(e: KeyboardEvent, index: number) {
    const step = e.shiftKey ? 0.1 : 0.01;
    const at = stops[index]!.offset;
    const to =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown'
        ? at - step
        : e.key === 'ArrowRight' || e.key === 'ArrowUp'
          ? at + step
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? 1
              : null;
    if (to !== null) {
      e.preventDefault();
      e.stopPropagation();
      const next = move(index, to, stops, 'stop-key');
      // The moved stop may have passed another one: keep the focus on it.
      if (next.index !== index) queueMicrotask(() => focusStop(next.index));
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      // Never reaches the editor, where it would delete the selected element.
      e.preventDefault();
      e.stopPropagation();
      const next = removeStop(stops, index);
      if (!next) return;
      selected = Math.min(index, next.length - 1);
      onchange(next);
      queueMicrotask(() => focusStop(selected));
    }
  }

  function focusStop(index: number) {
    bar?.querySelectorAll<HTMLButtonElement>('button')[index]?.focus();
  }
</script>

<!-- The "Add stop" button does what a click on the bar does. -->
<div
  class="bar"
  class:full={stops.length >= MAX_STOPS}
  bind:this={bar}
  data-testid="stop-bar"
  role="group"
  aria-label={label}
  onpointerdown={addAt}
  {onpointermove}
  onpointerup={() => {
    // A stop dragged past another one changed places: keyboard focus follows it.
    if (drag) focusStop(selected);
    drag = null;
  }}
  onpointercancel={() => (drag = null)}
>
  <div class="track" style:--fill={background}></div>
  {#each stops as stop, i (i)}
    <button
      type="button"
      role="slider"
      class="stop"
      class:selected={i === selected}
      style:left="{stop.offset * 100}%"
      style:--stop={colorOf(stop)}
      aria-label={tr('Stop {0}', i + 1)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(stop.offset * 100)}
      aria-valuetext={`${Math.round(stop.offset * 100)} %, ${describe(stop)}`}
      onpointerdown={(e) => grab(e, i)}
      onfocus={() => (selected = i)}
      onkeydown={(e) => onkeydown(e, i)}
    ></button>
  {/each}
</div>

<style>
  .bar {
    position: relative;
    height: 40px;
    margin: 0 7px;
    cursor: copy;
    touch-action: none;
  }
  .bar.full {
    cursor: default;
  }
  .track {
    position: absolute;
    inset: 0 0 auto;
    height: 20px;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    background:
      var(--fill),
      repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 / 10px 10px;
  }
  .stop {
    position: absolute;
    top: 16px;
    width: 14px;
    height: 20px;
    margin-left: -7px;
    padding: 0;
    border: 2px solid var(--color-text);
    border-radius: 3px;
    background:
      linear-gradient(var(--stop), var(--stop)),
      repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 / 6px 6px;
    box-shadow: var(--shadow-sm);
    cursor: ew-resize;
    touch-action: none;
  }
  .stop.selected {
    z-index: 1;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-accent-soft);
  }
  .stop:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: 2px;
  }
</style>
