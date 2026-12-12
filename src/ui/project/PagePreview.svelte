<script lang="ts">
  import { tr } from '@ui/i18n';
  import { bleedRect, liveArea, type ProjectSettings } from '@core/model';

  /** Live diagram of the page format: trim, bleed, padding and an example gutter. */
  let { settings }: { settings: ProjectSettings } = $props();

  const bleed = $derived(bleedRect(settings));
  const live = $derived(liveArea(settings));
  const valid = $derived(live.width > 0 && live.height > 0);
  // Example 2 × 3 grid to show the gutter.
  const cells = $derived.by(() => {
    if (!valid) return [];
    const g = Math.min(settings.defaultGutter, live.width / 4, live.height / 6);
    const cw = (live.width - g) / 2;
    const ch = (live.height - 2 * g) / 3;
    const out: { x: number; y: number; w: number; h: number }[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const wide = r === 1;
        if (wide && c === 1) continue;
        out.push({
          x: live.x + c * (cw + g),
          y: live.y + r * (ch + g),
          w: wide ? live.width : cw,
          h: ch,
        });
      }
    }
    return out;
  });
  const hair = $derived(Math.max(settings.width, settings.height) / 300);
</script>

<figure class="preview">
  <svg
    viewBox="{bleed.x - hair * 4} {bleed.y - hair * 4} {bleed.width + hair * 8} {bleed.height + hair * 8}"
    role="img"
    aria-label={tr('Page format preview')}
  >
    <rect
      x={bleed.x}
      y={bleed.y}
      width={bleed.width}
      height={bleed.height}
      fill="var(--color-guide-bleed)"
      opacity="0.35"
    />
    <rect x="0" y="0" width={settings.width} height={settings.height} fill="var(--color-paper)" />
    {#each cells as c, i (i)}
      <rect
        x={c.x}
        y={c.y}
        width={c.w}
        height={c.h}
        fill="none"
        stroke="var(--color-ink)"
        stroke-width={hair * 1.5}
      />
    {/each}
    {#if valid}
      <rect
        x={live.x}
        y={live.y}
        width={live.width}
        height={live.height}
        fill="none"
        stroke="var(--color-guide-live)"
        stroke-width={hair}
        stroke-dasharray="{hair * 4} {hair * 3}"
      />
    {/if}
  </svg>
  <figcaption>
    <span><i class="sw bleed"></i>{tr('Bleed')}</span>
    <span><i class="sw trim"></i>{tr('Trim')}</span>
    <span><i class="sw live"></i>{tr('Live area')}</span>
  </figcaption>
</figure>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    margin: 0;
    height: 100%;
  }
  svg {
    flex: 1;
    width: 100%;
    min-height: 0;
    max-height: 360px;
    filter: drop-shadow(var(--shadow-md));
  }
  figcaption {
    display: flex;
    gap: var(--space-6);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .sw {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }
  .bleed {
    background: var(--color-guide-bleed);
  }
  .trim {
    background: var(--color-paper);
    border: 1px solid var(--color-border-strong);
  }
  .live {
    border: 1.5px dashed var(--color-guide-live);
  }
</style>
