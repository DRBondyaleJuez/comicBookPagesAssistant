<script lang="ts">
  import { tr } from '@ui/i18n';
  import { histogramPath, histogramPeak, type Histogram } from '@core/imaging';

  let { data }: { data: Histogram | null } = $props();

  const W = 256;
  const H = 72;
  const paths = $derived.by(() => {
    if (!data || !data.total) return null;
    const peak = histogramPeak(data);
    return {
      r: histogramPath(data.r, W, H, peak),
      g: histogramPath(data.g, W, H, peak),
      b: histogramPath(data.b, W, H, peak),
      luma: histogramPath(data.luma, W, H, peak),
    };
  });
</script>

<figure class="histogram">
  <svg
    viewBox="0 0 {W} {H}"
    preserveAspectRatio="none"
    role="img"
    aria-label={tr('Histogram of the edited image')}
  >
    {#if paths}
      <path class="r" d={paths.r} />
      <path class="g" d={paths.g} />
      <path class="b" d={paths.b} />
      <path class="luma" d={paths.luma} />
    {/if}
  </svg>
  <figcaption>
    {tr('RGB and luma')}{#if data && !data.total}
      {tr('· fully transparent')}{/if}
  </figcaption>
</figure>

<style>
  .histogram {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
  }
  svg {
    display: block;
    width: 100%;
    height: 72px;
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
  }
  path {
    stroke: none;
  }
  .r {
    fill: var(--color-hist-red);
  }
  .g {
    fill: var(--color-hist-green);
  }
  .b {
    fill: var(--color-hist-blue);
  }
  .luma {
    fill: none;
    stroke: var(--color-hist-luma);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  figcaption {
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
  }
</style>
