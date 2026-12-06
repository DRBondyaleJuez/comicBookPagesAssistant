<script lang="ts">
  import { burstPoints } from '@core/geometry';
  import { computePanels, polygonPath } from '@core/layout';
  import { bleedRect, type Element, type Page, type ProjectSettings } from '@core/model';

  interface Props {
    page: Page;
    settings: ProjectSettings;
    /** Show the bleed area around the trim. */
    showBleed?: boolean;
    label?: string;
  }
  let { page, settings, showBleed = false, label }: Props = $props();

  const box = $derived(
    showBleed ? bleedRect(settings) : { x: 0, y: 0, width: settings.width, height: settings.height },
  );
  const panels = $derived(computePanels(page.layout, settings));
  const panelData = $derived(new Map(page.layout.panels.map((p) => [p.id, p])));
  const background = $derived(page.background.type === 'color' ? page.background.color : '#ffffff');

  function flatten(elements: Element[]): Element[] {
    return elements.flatMap((e) => (e.type === 'group' ? flatten(e.children) : [e]));
  }
  const below = $derived(flatten(page.elements.filter((e) => e.zLayer === 'below')));
  const above = $derived(flatten(page.elements.filter((e) => e.zLayer === 'above')));

  /** Outline points (page mm) for polygons, bursts and paths; null for boxes and ellipses. */
  function outline(e: Element): string | null {
    if (e.type !== 'shape' || e.shape === 'rect' || e.shape === 'ellipse') return null;
    const pts = e.shape === 'star' && e.burst ? burstPoints(e.burst, e.id) : e.points;
    if (pts.length < 2) return null;
    const path = polygonPath(pts.map((p) => ({ x: e.x + p.x * e.width, y: e.y + p.y * e.height })));
    return e.shape === 'path' && !e.closed ? path.slice(0, -1) : path;
  }

  function fillOf(e: Element): string {
    if (e.type === 'shape' && e.fill.type === 'color') return e.fill.color;
    if (e.type === 'shape' && e.fill.type === 'gradient') return e.fill.from;
    if (e.type === 'balloon') return '#ffffff';
    if (e.type === 'image') return '#b9b2a6';
    return 'none';
  }
</script>

{#snippet element(e: Element)}
  {#if e.visible}
    <g transform="rotate({e.rotation} {e.x + e.width / 2} {e.y + e.height / 2})" opacity={e.opacity}>
      {#if (e.type === 'shape' && e.shape === 'ellipse') || e.type === 'balloon'}
        <ellipse
          cx={e.x + e.width / 2}
          cy={e.y + e.height / 2}
          rx={e.width / 2}
          ry={e.height / 2}
          fill={fillOf(e)}
          stroke="#17161c"
          stroke-width="0.6"
        />
      {:else if outline(e) && e.type === 'shape'}
        <path d={outline(e)} fill={fillOf(e)} stroke={e.stroke.color} stroke-width={e.stroke.width} />
      {:else if e.type === 'text'}
        {#each [0.3, 0.55, 0.8] as f (f)}
          <line
            x1={e.x + e.width * 0.1}
            x2={e.x + e.width * 0.9}
            y1={e.y + e.height * f}
            y2={e.y + e.height * f}
            stroke={e.style.color}
            stroke-width={Math.max(0.6, e.height * 0.08)}
          />
        {/each}
      {:else}
        <rect
          x={e.x}
          y={e.y}
          width={e.width}
          height={e.height}
          fill={fillOf(e)}
          stroke={e.type === 'shape' ? e.stroke.color : 'none'}
          stroke-width={e.type === 'shape' ? e.stroke.width : 0}
        />
      {/if}
    </g>
  {/if}
{/snippet}

<svg
  class="thumb"
  viewBox="{box.x} {box.y} {box.width} {box.height}"
  preserveAspectRatio="xMidYMid meet"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
>
  <rect x={box.x} y={box.y} width={box.width} height={box.height} fill={background} />
  {#each below as e (e.id)}{@render element(e)}{/each}
  {#each panels as shape (shape.id)}
    {@const panel = panelData.get(shape.id)}
    <path
      d={polygonPath(shape.polygon)}
      fill={panel?.fill.type === 'color' ? panel.fill.color : 'none'}
      stroke={panel && panel.border.width <= 0 ? 'none' : (panel?.border.color ?? '#17161c')}
      stroke-width={Math.max(panel?.border.width ?? 0.5, settings.width / 160)}
    />
  {/each}
  {#each above as e (e.id)}{@render element(e)}{/each}
</svg>

<style>
  .thumb {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
