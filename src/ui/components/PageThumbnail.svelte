<script lang="ts">
  import { tx } from '@ui/i18n';
  import { fillSampleColor, linearGradientLine, radialGradientCircle } from '@core/fill';
  import { boundingBox, burstPoints } from '@core/geometry';
  import { balloonBody, balloonTails, balloonTextArea, pathToSvg } from '@core/balloons';
  import { computePanels, polygonPath } from '@core/layout';
  import {
    bleedRect,
    type AutoFit,
    type Fill,
    type Element,
    type Gradient,
    type Page,
    type ProjectSettings,
    type Rect,
    type TextStyle,
  } from '@core/model';
  import { fontStack, layoutBoxText } from '@core/text';
  import { sfxFace, sfxGeometry } from '@core/sfx';
  import { getFontOutlines } from '@services/fonts';
  import { getThumbnailContext } from '../stores/thumbnails.svelte';
  import { nearView } from '../lib/inView';

  interface Props {
    page: Page;
    settings: ProjectSettings;
    /** Show the bleed area around the trim. */
    showBleed?: boolean;
    label?: string;
  }
  let { page, settings, showBleed = false, label: labelText }: Props = $props();
  const label = $derived(tx(labelText));

  const box = $derived(
    showBleed ? bleedRect(settings) : { x: 0, y: 0, width: settings.width, height: settings.height },
  );
  const panels = $derived(computePanels(page.layout, settings));
  const panelData = $derived(new Map(page.layout.panels.map((p) => [p.id, p])));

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

  /** SFX letters as SVG path data in page mm, when the font's outlines are loaded. */
  function sfxPath(e: Element): string | null {
    if (e.type !== 'sfx') return null;
    const font = getFontOutlines().get(sfxFace(e));
    if (!font) return null;
    const r = (v: number) => Math.round(v * 100) / 100;
    return sfxGeometry(e, font)
      .glyphs.flatMap((g) => g.contours ?? [])
      .map((poly) => `M${poly.map((p) => `${r(e.x + p.x)} ${r(e.y + p.y)}`).join('L')}Z`)
      .join('');
  }
  function sfxColor(e: Element): string {
    if (e.type !== 'sfx') return '#17161c';
    if (e.fill.type === 'gradient') return `url(#${uid}-fill-${e.id})`;
    return fillSampleColor(e.fill) ?? '#b9b2a6';
  }

  const uid = $props.id();

  // In the editor, a raster thumbnail from the export renderer covers this
  // SVG sketch once it is ready (it shows real images and effects).
  const thumbnails = getThumbnailContext();
  /** Off-screen thumbnails draw nothing (and render no raster) until scrolled near. */
  let near = $state(false);
  const raster = $derived(showBleed || !near ? null : (thumbnails?.url(page, settings) ?? null));
  $effect(() => {
    if (!showBleed && near) thumbnails?.request(page, settings);
  });
  /** Balloons and text in "clip" mode are cut by their panel's outline. */
  function clipOf(e: Element): string | undefined {
    if ((e.type !== 'balloon' && e.type !== 'text') || e.containment !== 'clip' || !e.containerPanelId)
      return undefined;
    return panels.some((p) => p.id === e.containerPanelId) ? `url(#${uid}-${e.containerPanelId})` : undefined;
  }

  /** An SVG paint for a fill; gradients point at their definition (see the gradientDef snippet). */
  function paint(fill: Fill, key: string): string {
    if (fill.type === 'none') return 'none';
    if (fill.type === 'gradient') return `url(#${uid}-fill-${key})`;
    return fill.type === 'color' ? fill.color : fill.type === 'image' ? '#b9b2a6' : '#ffffff';
  }

  /** Every gradient on the page with the box it covers. */
  const gradients = $derived.by(() => {
    const found: { key: string; box: Rect; gradient: Gradient }[] = [];
    if (page.background.type === 'gradient')
      found.push({ key: 'background', box: bleedRect(settings), gradient: page.background });
    for (const shape of panels) {
      const fill = panelData.get(shape.id)?.fill;
      if (fill?.type === 'gradient')
        found.push({ key: shape.id, box: boundingBox(shape.polygon), gradient: fill });
    }
    for (const e of [...below, ...above])
      if ('fill' in e && e.fill.type === 'gradient') found.push({ key: e.id, box: e, gradient: e.fill });
    return found;
  });

  function fillOf(e: Element): string {
    if (e.type === 'image') return '#b9b2a6';
    if (e.type === 'shape' || e.type === 'balloon' || e.type === 'text') return paint(e.fill, e.id);
    return 'none';
  }
</script>

{#snippet gradientStops(gradient: Gradient)}
  {#each gradient.stops as s, i (i)}<stop offset={s.offset} stop-color={s.color} />{/each}
{/snippet}

{#snippet gradientDef(key: string, box: Rect, gradient: Gradient)}
  {#if gradient.kind === 'linear'}
    {@const line = linearGradientLine(box, gradient.angle)}
    <linearGradient
      id="{uid}-fill-{key}"
      gradientUnits="userSpaceOnUse"
      x1={line.from.x}
      y1={line.from.y}
      x2={line.to.x}
      y2={line.to.y}
    >
      {@render gradientStops(gradient)}
    </linearGradient>
  {:else}
    {@const circle = radialGradientCircle(box, gradient)}
    <radialGradient
      id="{uid}-fill-{key}"
      gradientUnits="userSpaceOnUse"
      cx={circle.center.x}
      cy={circle.center.y}
      r={circle.radius}
    >
      {@render gradientStops(gradient)}
    </radialGradient>
  {/if}
{/snippet}

{#snippet text(content: string, style: TextStyle, area: Rect, fit: AutoFit)}
  {@const layout = layoutBoxText(content, style, area, fit)}
  <text
    font-family={fontStack(style.fontFamily)}
    font-size={layout.font.size}
    font-weight={style.fontWeight}
    font-style={style.italic ? 'italic' : 'normal'}
    fill={style.color}
    stroke={style.outline.width > 0 ? style.outline.color : 'none'}
    stroke-width={style.outline.width * 2 * layout.scale}
    stroke-linejoin="round"
    paint-order="stroke"
    dominant-baseline="central"
    text-anchor={layout.vertical ? 'middle' : 'start'}
  >
    {#each layout.runs as run, i (i)}
      <tspan
        x={run.chars ? run.chars.map((c) => area.x + run.x + c).join(' ') : area.x + run.x}
        y={area.y + run.y}
      >
        {run.text}
      </tspan>
    {/each}
  </text>
{/snippet}

{#snippet element(e: Element)}
  {#if e.visible}
    <g clip-path={clipOf(e)}>
      <g transform="rotate({e.rotation} {e.x + e.width / 2} {e.y + e.height / 2})" opacity={e.opacity}>
        {#if e.type === 'balloon'}
          {@const parts = [balloonBody(e), ...balloonTails(e)].map(pathToSvg)}
          {@const d = parts.join('')}
          <!-- Merged outline: stroke at twice the width, then fill over the inner half. -->
          <path
            {d}
            fill="none"
            stroke={e.stroke.color}
            stroke-width={e.stroke.width * 2}
            stroke-linejoin="round"
          />
          <!-- Each part filled on its own, so overlapping parts never cancel out. -->
          {#each parts as part, i (i)}<path d={part} fill={fillOf(e)} />{/each}
          {@render text(e.text, e.style, balloonTextArea(e), 'shrinkText')}
        {:else if e.type === 'shape' && e.shape === 'ellipse'}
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
          {#if e.fill.type !== 'none'}
            <rect x={e.x} y={e.y} width={e.width} height={e.height} fill={fillOf(e)} />
          {/if}
          {@render text(e.text, e.style, e, e.autoFit)}
        {:else if e.type === 'sfx'}
          {@const d = sfxPath(e)}
          {@const outline = e.outlines.reduce((sum, o) => sum + o.width, 0)}
          {#if d}
            {#if outline > 0}
              <path
                {d}
                fill="none"
                stroke={e.outlines.at(-1)!.color}
                stroke-width={outline * 2}
                stroke-linejoin="round"
              />
            {/if}
            <path {d} fill={sfxColor(e)} />
          {:else}
            <text
              x={e.x + e.width / 2}
              y={e.y + e.height * 0.8}
              text-anchor="middle"
              font-family={fontStack(e.fontFamily)}
              font-weight={e.fontWeight}
              font-size={e.height * 0.9}
              textLength={e.width}
              lengthAdjust="spacingAndGlyphs"
              fill={sfxColor(e)}
            >
              {e.text}
            </text>
          {/if}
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
    </g>
  {/if}
{/snippet}

<div class="thumb" use:nearView={() => (near = true)}>
  <svg
    class="sketch"
    viewBox="{box.x} {box.y} {box.width} {box.height}"
    preserveAspectRatio="xMidYMid meet"
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : 'true'}
  >
    {#if near}
      <defs>
        {#each panels as shape (shape.id)}
          <clipPath id="{uid}-{shape.id}"><path d={polygonPath(shape.polygon)} /></clipPath>
        {/each}
        {#each gradients as g (g.key)}{@render gradientDef(g.key, g.box, g.gradient)}{/each}
      </defs>
      <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="#ffffff" />
      {#if page.background.type === 'color' || page.background.type === 'gradient'}
        <rect
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          fill={paint(page.background, 'background')}
        />
      {/if}
      {#each below as e (e.id)}{@render element(e)}{/each}
      {#each panels as shape (shape.id)}
        {@const panel = panelData.get(shape.id)}
        <path
          d={polygonPath(shape.polygon)}
          fill={panel && (panel.fill.type === 'color' || panel.fill.type === 'gradient')
            ? paint(panel.fill, panel.id)
            : 'none'}
          stroke={panel && panel.border.width <= 0 ? 'none' : (panel?.border.color ?? '#17161c')}
          stroke-width={Math.max(panel?.border.width ?? 0.5, settings.width / 160)}
        />
      {/each}
      {#each above as e (e.id)}{@render element(e)}{/each}
    {/if}
  </svg>
  {#if raster}<img class="raster" src={raster} alt="" draggable="false" />{/if}
</div>

<style>
  .thumb {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
  }
  .sketch {
    display: block;
    width: 100%;
    height: 100%;
  }
  .raster {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
  }
</style>
