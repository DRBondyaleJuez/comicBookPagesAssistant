<script lang="ts">
  import { bleedRect, liveArea } from '@core/model';
  import { tick } from 'svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();

  /** Space around the page, in screen px. */
  const MARGIN = 48;

  let viewport: HTMLDivElement | undefined = $state();
  let svg: SVGSVGElement | undefined = $state();
  let size = $state({ w: 0, h: 0 });
  let panning = $state<{ x: number; y: number; left: number; top: number } | null>(null);
  let spaceHeld = $state(false);

  const settings = $derived(doc.project.settings);
  const page = $derived(editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined);
  const bleed = $derived(bleedRect(settings));
  const live = $derived(liveArea(settings));
  const pageW = $derived(bleed.width * editor.zoom);
  const pageH = $derived(bleed.height * editor.zoom);
  const contentW = $derived(Math.max(size.w, pageW + MARGIN * 2));
  const contentH = $derived(Math.max(size.h, pageH + MARGIN * 2));
  const background = $derived(page?.background.type === 'color' ? page.background.color : '#ffffff');
  const panelBorder = $derived(page?.layout.panels[0]?.border);
  const handMode = $derived(editor.tool === 'hand' || spaceHeld);

  // Keep the fit zoom up to date with the viewport and page size.
  $effect(() => {
    if (size.w === 0 || size.h === 0) return;
    const fit = Math.min((size.w - MARGIN * 2) / bleed.width, (size.h - MARGIN * 2) / bleed.height);
    editor.fitZoom = Math.max(0.05, fit);
    if (editor.zoomMode === 'fit') editor.zoom = editor.fitZoom;
  });

  $effect(() => {
    if (!viewport) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) size = { w: entry.contentRect.width, h: entry.contentRect.height };
    });
    ro.observe(viewport);
    return () => ro.disconnect();
  });

  function toPageMm(e: PointerEvent | WheelEvent) {
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  async function onwheel(e: WheelEvent) {
    if (!(e.ctrlKey || e.metaKey) || !viewport) return;
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const before = editor.zoom;
    const ox = e.clientX - rect.left + viewport.scrollLeft;
    const oy = e.clientY - rect.top + viewport.scrollTop;
    editor.zoomBy(Math.exp(-e.deltaY * 0.0025));
    await tick();
    const ratio = editor.zoom / before;
    viewport.scrollLeft = ox * ratio - (e.clientX - rect.left);
    viewport.scrollTop = oy * ratio - (e.clientY - rect.top);
  }

  function onpointerdown(e: PointerEvent) {
    if (!viewport || !(handMode || e.button === 1)) return;
    e.preventDefault();
    viewport.setPointerCapture(e.pointerId);
    panning = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
  }

  function onpointermove(e: PointerEvent) {
    editor.cursor = toPageMm(e);
    if (panning && viewport) {
      viewport.scrollLeft = panning.left - (e.clientX - panning.x);
      viewport.scrollTop = panning.top - (e.clientY - panning.y);
    }
  }

  function endPan() {
    panning = null;
  }

  function onkey(e: KeyboardEvent, down: boolean) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.code === 'Space') {
      spaceHeld = down;
      if (down) e.preventDefault();
    }
  }
</script>

<svelte:window
  onkeydown={(e) => onkey(e, true)}
  onkeyup={(e) => onkey(e, false)}
  onblur={() => (spaceHeld = false)}
/>

<div
  bind:this={viewport}
  class="viewport"
  class:hand={handMode}
  class:panning={panning !== null}
  role="application"
  aria-label="Page canvas"
  {onwheel}
  {onpointerdown}
  {onpointermove}
  onpointerup={endPan}
  onpointercancel={endPan}
  onpointerleave={() => (editor.cursor = null)}
>
  <div class="content" style:width="{contentW}px" style:height="{contentH}px">
    {#if page}
      <svg
        bind:this={svg}
        class="page"
        width={pageW}
        height={pageH}
        viewBox="{bleed.x} {bleed.y} {bleed.width} {bleed.height}"
        style:left="{(contentW - pageW) / 2}px"
        style:top="{(contentH - pageH) / 2}px"
        role="img"
        aria-label="Page preview"
      >
        <defs>
          <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path
              d="M 10 0 L 0 0 0 10"
              fill="none"
              stroke="var(--color-guide-live)"
              stroke-width="0.12"
              opacity="0.6"
            />
          </pattern>
        </defs>

        <rect x={bleed.x} y={bleed.y} width={bleed.width} height={bleed.height} fill={background} />

        {#if editor.overlays.grid}
          <rect x="0" y="0" width={settings.width} height={settings.height} fill="url(#grid)" />
        {/if}

        {#if panelBorder}
          <rect
            x={live.x}
            y={live.y}
            width={live.width}
            height={live.height}
            fill="none"
            stroke={panelBorder.color}
            stroke-width={panelBorder.width}
          />
        {/if}

        {#if editor.overlays.bleed && settings.bleed > 0}
          <path
            fill="var(--color-guide-bleed)"
            fill-rule="evenodd"
            opacity="0.35"
            d="M{bleed.x} {bleed.y}h{bleed.width}v{bleed.height}h{-bleed.width}Z M0 0v{settings.height}h{settings.width}v{-settings.height}Z"
          />
        {/if}
        <rect
          x="0"
          y="0"
          width={settings.width}
          height={settings.height}
          fill="none"
          stroke="var(--color-guide-bleed)"
          stroke-width={1 / editor.zoom}
        />

        {#if editor.overlays.liveArea}
          <rect
            x={live.x}
            y={live.y}
            width={live.width}
            height={live.height}
            fill="none"
            stroke="var(--color-guide-live)"
            stroke-width={1 / editor.zoom}
            stroke-dasharray="{4 / editor.zoom} {3 / editor.zoom}"
          />
        {/if}
      </svg>
    {/if}
  </div>
</div>

<style>
  .viewport {
    position: relative;
    flex: 1;
    min-width: 0;
    overflow: auto;
    background:
      radial-gradient(
        circle at 50% 40%,
        color-mix(in srgb, var(--color-bg) 70%, transparent),
        transparent 70%
      ),
      var(--color-backdrop);
  }
  .viewport:focus-visible {
    outline-offset: -2px;
  }
  .hand {
    cursor: grab;
  }
  .panning {
    cursor: grabbing;
  }
  .content {
    position: relative;
  }
  .page {
    position: absolute;
    box-shadow: var(--shadow-page);
  }
</style>
