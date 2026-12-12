<script lang="ts">
  import { tx } from '@ui/i18n';
  interface Props {
    /** Current width of the pane being resized, in px. */
    size: number;
    min?: number;
    max?: number;
    /** Which side of the handle the pane is on. */
    side: 'left' | 'right';
    label: string;
    onresize?: (size: number) => void;
  }
  let { size = $bindable(), min = 160, max = 520, side, label: labelText, onresize }: Props = $props();
  const label = $derived(tx(labelText));

  let dragging = $state(false);

  function set(v: number) {
    size = Math.round(Math.min(max, Math.max(min, v)));
    onresize?.(size);
  }

  function onpointerdown(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    dragging = true;
    const startX = e.clientX;
    const startSize = size;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      set(side === 'left' ? startSize + dx : startSize - dx);
    };
    const up = () => {
      dragging = false;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  function onkeydown(e: KeyboardEvent) {
    const step = e.shiftKey ? 40 : 10;
    const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === grow) set(size + step);
    else if (e.key === shrink) set(size - step);
    else return;
    e.preventDefault();
  }
</script>

<!-- A focusable separator is the ARIA window-splitter pattern. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="resizer"
  class:dragging
  role="separator"
  aria-orientation="vertical"
  aria-label={label}
  aria-valuenow={size}
  aria-valuemin={min}
  aria-valuemax={max}
  tabindex="0"
  {onpointerdown}
  {onkeydown}
></div>

<style>
  .resizer {
    position: relative;
    width: 1px;
    flex: none;
    background: var(--color-border);
    cursor: col-resize;
    touch-action: none;
  }
  .resizer::after {
    content: '';
    position: absolute;
    inset: 0 -4px;
  }
  .resizer:hover,
  .resizer:focus-visible,
  .dragging {
    background: var(--color-accent);
    outline: none;
  }
</style>
