<script lang="ts">
  import type { Renderer } from '@canvas/renderer';
  import { FrameStats } from '@core/perf';
  import { pageCount } from '@core/model';
  import { getImagingPipeline } from '@services/imaging';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getThumbnailContext } from '../stores/thumbnails.svelte';

  /** Hidden performance overlay, shown with ?perf in the address. */
  let { renderer }: { renderer: Renderer } = $props();

  const doc = getDocumentContext();
  const thumbnails = getThumbnailContext();
  const frames = new FrameStats(120);

  interface Snapshot {
    fps: number;
    frameP95: number;
    draw: { mean: number; p95: number; max: number; slow: number };
    overlayP95: number;
    images: ReturnType<Renderer['perfInfo']>['images'];
    nodes: number;
    adjusted: ReturnType<ReturnType<typeof getImagingPipeline>['stats']>;
    thumbs: { pages: number; queued: number } | null;
    heap: number | null;
  }
  let snap = $state<Snapshot | null>(null);

  $effect(() => {
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      frames.add(now - last);
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const timer = setInterval(() => {
      const draw = renderer.drawStats.content;
      const info = renderer.perfInfo();
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      snap = {
        fps: frames.fps,
        frameP95: frames.percentile(0.95),
        draw: {
          mean: draw.mean,
          p95: draw.percentile(0.95),
          max: draw.max,
          slow: draw.count ? draw.countOver(16.7) : 0,
        },
        overlayP95: renderer.drawStats.overlays.percentile(0.95),
        images: info.images,
        nodes: info.nodes,
        adjusted: getImagingPipeline().stats(),
        thumbs: thumbnails?.stats() ?? null,
        heap: memory ? memory.usedJSHeapSize : null,
      };
    }, 500);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  });

  const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;
  const ms = (n: number) => `${n.toFixed(1)} ms`;
</script>

{#if snap}
  <aside class="perf" aria-label="Performance">
    <dl>
      <dt>FPS</dt>
      <dd class:bad={snap.fps < 50}>{snap.fps.toFixed(0)} <small>p95 frame {ms(snap.frameP95)}</small></dd>
      <dt>Canvas draw</dt>
      <dd class:bad={snap.draw.p95 > 16.7}>
        {ms(snap.draw.mean)}
        <small>p95 {ms(snap.draw.p95)} · max {ms(snap.draw.max)} · {snap.draw.slow} slow</small>
      </dd>
      <dt>Overlay draw</dt>
      <dd>{ms(snap.overlayP95)} <small>p95</small></dd>
      <dt>Shapes</dt>
      <dd>{snap.nodes}</dd>
      {#if snap.images}
        <dt>Images</dt>
        <dd>
          {snap.images.images} · {mb(snap.images.bytes)} / {mb(snap.images.maxBytes)}
          <small>{snap.images.evicted} evicted</small>
        </dd>
      {/if}
      <dt>Adjusted</dt>
      <dd>
        {snap.adjusted.images} · {mb(snap.adjusted.bytes)} / {mb(snap.adjusted.maxBytes)}
        <small>{snap.adjusted.engine}</small>
      </dd>
      {#if snap.thumbs}
        <dt>Thumbnails</dt>
        <dd>{snap.thumbs.pages} <small>{snap.thumbs.queued} queued</small></dd>
      {/if}
      <dt>Project</dt>
      <dd>{pageCount(doc.project)} pages · {Object.keys(doc.project.assets).length} images</dd>
      {#if snap.heap !== null}
        <dt>JS heap</dt>
        <dd>{mb(snap.heap)}</dd>
      {/if}
    </dl>
  </aside>
{/if}

<style>
  .perf {
    position: absolute;
    top: var(--space-4);
    left: var(--space-4);
    z-index: 5;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--color-bg) 88%, transparent);
    box-shadow: var(--shadow-md);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--color-text);
    pointer-events: none;
  }
  dl {
    display: grid;
    grid-template-columns: auto auto;
    gap: var(--space-1) var(--space-4);
    margin: 0;
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  small {
    color: var(--color-text-muted);
  }
  .bad {
    color: var(--color-danger);
  }
</style>
