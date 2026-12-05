<script lang="ts">
  import { untrack } from 'svelte';
  import { Renderer, type CanvasColors, type GuideAxis, type GuideChange } from '@canvas/renderer';
  import { screenToWorld } from '@canvas/viewport';
  import { addGuide, moveGuide, removeGuide } from '@core/commands';
  import { bleedRect, type Point } from '@core/model';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { theme } from '../theme/theme.svelte';
  import Ruler from './Ruler.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();

  let stageEl: HTMLDivElement | undefined = $state();
  let renderer = $state.raw<Renderer | null>(null);
  let size = $state({ width: 0, height: 0 });
  let spaceHeld = $state(false);
  let panning = $state<{ id: number; x: number; y: number } | null>(null);
  let screenCursor = $state<Point | null>(null);

  const settings = $derived(doc.project.settings);
  const handMode = $derived(editor.tool === 'hand' || spaceHeld);

  function readColors(el: HTMLElement): CanvasColors {
    const css = getComputedStyle(el);
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    return {
      bleedTint: v('--color-guide-bleed', 'rgba(255,92,108,0.5)'),
      trim: v('--color-guide-bleed', 'rgba(255,92,108,0.8)'),
      live: v('--color-guide-live', 'rgba(122,184,255,0.8)'),
      safe: v('--color-guide-safe', 'rgba(95,211,154,0.75)'),
      grid: v('--color-guide-grid', 'rgba(168,162,180,0.22)'),
      center: v('--color-guide-center', 'rgba(242,193,78,0.7)'),
      guide: v('--color-guide', '#19d3ff'),
      projectGuide: v('--color-guide-project', '#d066ff'),
      shadow: 'rgba(0,0,0,0.5)',
    };
  }

  function onGuideChange(change: GuideChange) {
    const pageId = editor.currentPageId ?? undefined;
    const target = { scope: change.scope, pageId, axis: change.axis, index: change.index };
    if (change.position === null) doc.run(removeGuide, target);
    else doc.run(moveGuide, { ...target, position: change.position });
  }

  // Create the renderer once the stage element exists.
  $effect(() => {
    const el = stageEl;
    if (!el) return;
    const r = new Renderer(el, doc.store, { onGuideChange });
    renderer = r;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      size = { width: entry.contentRect.width, height: entry.contentRect.height };
      r.setSize(size.width, size.height);
      editor.viewportSize = { width: size.width, height: size.height };
      editor.applyFit();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      r.destroy();
      renderer = null;
    };
  });

  $effect(() => {
    renderer?.setPage(editor.currentPageId);
  });

  $effect(() => {
    renderer?.setView(editor.viewTransform);
  });

  $effect(() => {
    renderer?.setOverlays($state.snapshot(editor.overlays));
  });

  $effect(() => {
    void theme.current;
    if (renderer && stageEl) renderer.setColors(readColors(stageEl));
  });

  $effect(() => {
    renderer?.setInteractive(!handMode);
  });

  // Fitting frames the page with its bleed; refit when the page size changes.
  $effect(() => {
    editor.contentRect = bleedRect(settings);
    untrack(() => editor.applyFit());
  });

  // ---------- pointer: pan, pinch, cursor ----------

  // Plain bookkeeping for active touches; nothing renders from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const touches = new Map<number, Point>();
  let pinch: { distance: number; zoom: number } | null = null;

  function local(e: { clientX: number; clientY: number }): Point {
    const r = stageEl!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  $effect(() => {
    const el = stageEl;
    if (!el) return;
    const onwheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        // Trackpad pinch arrives as Ctrl+wheel with small deltas.
        editor.zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)), local(e));
      } else {
        const unit = e.deltaMode === 1 ? 16 : 1;
        const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        editor.panBy(-dx * unit, -dy * unit);
      }
    };
    el.addEventListener('wheel', onwheel, { passive: false });
    return () => el.removeEventListener('wheel', onwheel);
  });

  function onpointerdown(e: PointerEvent) {
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, local(e));
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinch = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: editor.zoom };
        panning = null;
        return;
      }
    }
    if (!(handMode || e.button === 1 || e.pointerType === 'touch')) return;
    e.preventDefault();
    stageEl?.setPointerCapture(e.pointerId);
    panning = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  function onpointermove(e: PointerEvent) {
    const p = local(e);
    screenCursor = p;
    editor.cursor = screenToWorld(editor.viewTransform, p);
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      const prev = touches.get(e.pointerId)!;
      touches.set(e.pointerId, p);
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()];
        const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
        editor.panBy((p.x - prev.x) / 2, (p.y - prev.y) / 2);
        editor.zoomTo((pinch.zoom * distance) / pinch.distance, mid);
        return;
      }
    }
    if (panning?.id === e.pointerId) {
      editor.panBy(e.clientX - panning.x, e.clientY - panning.y);
      panning = { ...panning, x: e.clientX, y: e.clientY };
    }
  }

  function endPointer(e: PointerEvent) {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (panning?.id === e.pointerId) panning = null;
  }

  function onkey(e: KeyboardEvent, down: boolean) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="listbox"]')) return;
    if (e.code === 'Space') {
      spaceHeld = down;
      if (down) e.preventDefault();
    }
  }

  // ---------- guides from rulers ----------

  function startGuide(axis: GuideAxis, e: PointerEvent) {
    if (!editor.currentPageId || !stageEl) return;
    e.preventDefault();
    const ruler = e.currentTarget as HTMLElement;
    ruler.setPointerCapture(e.pointerId);
    const positionOf = (ev: PointerEvent) => {
      const w = screenToWorld(editor.viewTransform, local(ev));
      return Math.round((axis === 'vertical' ? w.x : w.y) * 10) / 10;
    };
    const inside = (ev: PointerEvent) => {
      const p = local(ev);
      return axis === 'vertical' ? p.x >= 0 : p.y >= 0;
    };
    const move = (ev: PointerEvent) => {
      renderer?.setPreviewGuide(inside(ev) ? { axis, position: positionOf(ev) } : null);
      onpointermove(ev);
    };
    const up = (ev: PointerEvent) => {
      ruler.removeEventListener('pointermove', move);
      ruler.removeEventListener('pointerup', up);
      ruler.removeEventListener('pointercancel', up);
      renderer?.setPreviewGuide(null);
      if (ev.type === 'pointerup' && inside(ev) && editor.currentPageId) {
        doc.run(addGuide, {
          scope: editor.guideScope,
          pageId: editor.currentPageId,
          axis,
          position: positionOf(ev),
        });
      }
    };
    ruler.addEventListener('pointermove', move);
    ruler.addEventListener('pointerup', up);
    ruler.addEventListener('pointercancel', up);
  }
</script>

<svelte:window
  onkeydown={(e) => onkey(e, true)}
  onkeyup={(e) => onkey(e, false)}
  onblur={() => (spaceHeld = false)}
/>

<div class="canvas-area" class:no-rulers={!editor.rulers}>
  {#if editor.rulers}
    <div class="corner" aria-hidden="true"></div>
    <div class="top">
      <Ruler
        orientation="horizontal"
        length={size.width}
        origin={editor.panX}
        zoom={editor.zoom}
        unit={settings.unit}
        dpi={settings.dpi}
        marker={screenCursor?.x ?? null}
        onpointerdown={(e) => startGuide('horizontal', e)}
      />
    </div>
    <div class="left">
      <Ruler
        orientation="vertical"
        length={size.height}
        origin={editor.panY}
        zoom={editor.zoom}
        unit={settings.unit}
        dpi={settings.dpi}
        marker={screenCursor?.y ?? null}
        onpointerdown={(e) => startGuide('vertical', e)}
      />
    </div>
  {/if}
  <div
    bind:this={stageEl}
    class="stage"
    class:hand={handMode}
    class:panning={panning !== null}
    role="img"
    aria-label="Page preview"
    {onpointerdown}
    {onpointermove}
    onpointerup={endPointer}
    onpointercancel={endPointer}
    onpointerleave={() => {
      editor.cursor = null;
      screenCursor = null;
    }}
  ></div>
</div>

<style>
  .canvas-area {
    position: relative;
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr);
    grid-template-rows: 20px minmax(0, 1fr);
    background: var(--color-backdrop);
  }
  .canvas-area.no-rulers {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .corner {
    background: var(--color-surface);
    border-right: 1px solid var(--color-border);
    border-bottom: 1px solid var(--color-border);
  }
  .top,
  .left {
    overflow: hidden;
  }
  .stage {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    touch-action: none;
  }
  .stage.hand {
    cursor: grab;
  }
  .stage.panning {
    cursor: grabbing;
  }
</style>
