<script lang="ts">
  import { tr } from '@ui/i18n';
  import { rulerTicks } from '@canvas/rulers';
  import type { Unit } from '@core/model';
  import { theme } from '../theme/theme.svelte';

  interface Props {
    orientation: 'horizontal' | 'vertical';
    /** Length of the ruler in CSS px. */
    length: number;
    /** Screen position of world 0 along the ruler. */
    origin: number;
    zoom: number;
    unit: Unit;
    dpi: number;
    /** Cursor position along the ruler in screen px. */
    marker: number | null;
    onpointerdown?: (e: PointerEvent) => void;
  }

  let { orientation, length, origin, zoom, unit, dpi, marker, onpointerdown }: Props = $props();

  const THICKNESS = 20;
  let canvas: HTMLCanvasElement | undefined = $state();
  const horizontal = $derived(orientation === 'horizontal');

  $effect(() => {
    if (!canvas) return;
    void theme.current;
    const dpr = window.devicePixelRatio || 1;
    const w = horizontal ? length : THICKNESS;
    const h = horizontal ? THICKNESS : length;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const css = getComputedStyle(canvas);
    const tick = css.getPropertyValue('--color-text-subtle').trim() || '#888';
    const text = css.getPropertyValue('--color-text-muted').trim() || '#aaa';
    const accent = css.getPropertyValue('--color-accent').trim() || '#f60';
    const font = css.getPropertyValue('--font-sans').trim() || 'sans-serif';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = `9px ${font}`;
    ctx.textBaseline = 'top';
    ctx.lineWidth = 1;
    ctx.strokeStyle = tick;
    ctx.fillStyle = text;

    ctx.beginPath();
    for (const t of rulerTicks(length, origin, zoom, unit, dpi)) {
      const p = Math.round(t.pos) + 0.5;
      const size = t.major ? THICKNESS : 5;
      if (horizontal) {
        ctx.moveTo(p, THICKNESS);
        ctx.lineTo(p, THICKNESS - size);
        if (t.label) ctx.fillText(t.label, p + 3, 2);
      } else {
        ctx.moveTo(THICKNESS, p);
        ctx.lineTo(THICKNESS - size, p);
        if (t.label) {
          ctx.save();
          ctx.translate(2, p + 3);
          ctx.rotate(Math.PI / 2);
          ctx.fillText(t.label, 0, -9);
          ctx.restore();
        }
      }
    }
    ctx.stroke();

    if (marker !== null) {
      ctx.strokeStyle = accent;
      ctx.beginPath();
      const m = Math.round(marker) + 0.5;
      if (horizontal) {
        ctx.moveTo(m, 0);
        ctx.lineTo(m, THICKNESS);
      } else {
        ctx.moveTo(0, m);
        ctx.lineTo(THICKNESS, m);
      }
      ctx.stroke();
    }
  });
</script>

<canvas
  bind:this={canvas}
  class="ruler {orientation}"
  style:width={horizontal ? `${length}px` : `${THICKNESS}px`}
  style:height={horizontal ? `${THICKNESS}px` : `${length}px`}
  aria-label={horizontal
    ? tr('Horizontal ruler: drag down to add a guide')
    : tr('Vertical ruler: drag right to add a guide')}
  {onpointerdown}
></canvas>

<style>
  .ruler {
    display: block;
    background: var(--color-surface);
    touch-action: none;
  }
  .horizontal {
    border-bottom: 1px solid var(--color-border);
    cursor: ns-resize;
  }
  .vertical {
    border-right: 1px solid var(--color-border);
    cursor: ew-resize;
  }
</style>
