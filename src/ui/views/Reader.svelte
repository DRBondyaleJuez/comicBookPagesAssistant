<script lang="ts">
  import { tr } from '@ui/i18n';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import File from '@lucide/svelte/icons/file';
  import ScanSearch from '@lucide/svelte/icons/scan-search';
  import X from '@lucide/svelte/icons/x';
  import { fitTransform, guidedFrames, spreadsOf, stepReader, type ReaderPosition } from '@core/layout';
  import { orderedPageIds, type PageId, type Rect } from '@core/model';
  import { IconButton } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getPageImageContext } from '../stores/pageImages.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const images = getPageImageContext();

  const project = $derived(doc.project);
  const settings = $derived(project.settings);
  const rtl = $derived(settings.readingDirection === 'rtl');
  const pageIds = $derived(orderedPageIds(project));
  const spreads = $derived(spreadsOf(pageIds, settings.readingDirection, settings.firstPageAlone));

  let mode = $state<'single' | 'double'>(editor.spread ? 'double' : 'single');
  let guided = $state(false);
  let pos = $state<ReaderPosition>({ index: 0, frame: -1 });

  /** Pages of the spread or page at `index`, with their slot (0 = left, 1 = right). */
  function shown(index: number): { id: PageId; slot: number }[] {
    if (mode === 'single') {
      const id = pageIds[index];
      return id ? [{ id, slot: 0 }] : [];
    }
    const s = spreads[index];
    if (!s) return [];
    return [...(s.left ? [{ id: s.left, slot: 0 }] : []), ...(s.right ? [{ id: s.right, slot: 1 }] : [])];
  }
  const count = $derived(mode === 'single' ? pageIds.length : spreads.length);

  /** Where a page is in the current mode's list. */
  function indexOf(id: PageId): number {
    if (mode === 'single') return Math.max(0, pageIds.indexOf(id));
    return Math.max(
      0,
      spreads.findIndex((s) => s.left === id || s.right === id),
    );
  }

  // Start at the page being edited.
  if (editor.currentPageId) pos = { index: indexOf(editor.currentPageId), frame: -1 };

  // A cache, not state: frames only change with the page, which closes nothing here.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const framesCache = new Map<PageId, Rect[]>();
  function framesOf(index: number): number {
    if (!guided || mode !== 'single') return 0;
    const id = pageIds[index];
    const page = id ? project.pages[id] : undefined;
    if (!id || !page) return 0;
    let frames = framesCache.get(id);
    if (!frames) {
      frames = guidedFrames(page, settings);
      framesCache.set(id, frames);
    }
    return frames.length;
  }

  function go(delta: 1 | -1) {
    const next = stepReader(pos, delta, count, framesOf);
    if (next) pos = next;
  }
  function setMode(next: 'single' | 'double') {
    const first = shown(pos.index)[0]?.id;
    mode = next;
    if (next === 'double') guided = false;
    pos = { index: first ? indexOf(first) : 0, frame: -1 };
  }
  function toggleGuided() {
    if (mode === 'double') setMode('single');
    guided = !guided;
    pos = { index: pos.index, frame: -1 };
  }

  let width = $state(0);
  let height = $state(0);
  const view = $derived.by(() => {
    const pages = shown(pos.index);
    const w = settings.width;
    let rect: Rect;
    if (pos.frame >= 0 && pages[0]) {
      rect = framesCache.get(pages[0].id)?.[pos.frame] ?? { x: 0, y: 0, width: w, height: settings.height };
    } else {
      const slots = pages.map((p) => p.slot);
      const x1 = Math.min(...slots) * w;
      const x2 = (Math.max(...slots) + 1) * w;
      rect = { x: x1, y: 0, width: x2 - x1, height: settings.height };
    }
    return {
      pages,
      t: fitTransform(rect, { width: width || 1, height: height || 1 }, pos.frame >= 0 ? 16 : 32),
    };
  });

  // Warm up the next pages.
  $effect(() => {
    for (const p of shown(pos.index + 1)) images.url(p.id, settings.width * view.t.scale);
  });

  const label = $derived.by(() => {
    const nums = view.pages.map((p) => pageIds.indexOf(p.id) + 1).sort((a, b) => a - b);
    const pages = nums.length > 1 ? tr('Pages {0}', `${nums[0]}–${nums[1]}`) : tr('Page {0}', nums[0] ?? 0);
    const frame = pos.frame >= 0 ? ` · ${tr('panel {0} of {1}', pos.frame + 1, framesOf(pos.index))}` : '';
    return `${tr('{0} of {1}', pages, pageIds.length)}${frame}`;
  });

  function close() {
    const first = view.pages[0]?.id;
    if (first) editor.openPage(first);
    editor.readerOpen = false;
  }

  function onkeydowncapture(e: KeyboardEvent) {
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === forward || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) go(1);
    else if (e.key === back || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) go(-1);
    else if (e.key === 'Home') pos = { index: 0, frame: -1 };
    else if (e.key === 'End') pos = { index: count - 1, frame: -1 };
    else if (e.key === 'Escape') close();
    else if (e.key.toLowerCase() === 'd') setMode(mode === 'double' ? 'single' : 'double');
    else if (e.key.toLowerCase() === 'g') toggleGuided();
    else if (e.key !== 'Tab' && e.key !== 'Enter') {
      // Everything else stays out of the editor behind the reader.
      e.stopPropagation();
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    wake();
  }

  // Swipes and taps: the outer thirds turn the page.
  let down: { x: number; y: number } | null = null;
  function onpointerdown(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('.bar')) return;
    down = { x: e.clientX, y: e.clientY };
  }
  function onpointerup(e: PointerEvent) {
    if (!down) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    down = null;
    const sign = rtl ? -1 : 1;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? (sign as 1 | -1) : (-sign as 1 | -1));
    else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      const third = e.clientX / (width || 1);
      if (third > 2 / 3) go(rtl ? -1 : 1);
      else if (third < 1 / 3) go(rtl ? 1 : -1);
      else wake();
    }
  }

  // Controls fade out while reading and come back on mouse move.
  let awake = $state(true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function wake() {
    awake = true;
    clearTimeout(timer);
    timer = setTimeout(() => (awake = false), 2500);
  }
  wake();

  let root: HTMLElement | undefined = $state();
  $effect(() => {
    root?.focus();
    root?.requestFullscreen?.().catch(() => {});
    return () => {
      clearTimeout(timer);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  });
</script>

<svelte:window {onkeydowncapture} />

<div
  class="reader"
  class:awake
  bind:this={root}
  bind:clientWidth={width}
  bind:clientHeight={height}
  role="dialog"
  aria-modal="true"
  aria-label={tr('Reader')}
  tabindex="-1"
  data-testid="reader"
  data-index={pos.index}
  data-frame={pos.frame}
  data-mode={mode}
  {onpointerdown}
  {onpointerup}
  onpointermove={wake}
>
  <div
    class="stage"
    style:transform="translate({view.t.x}px, {view.t.y}px) scale({view.t.scale})"
    style:width="{settings.width * 2}px"
    style:height="{settings.height}px"
  >
    {#each view.pages as p (p.id)}
      {@const url = images.url(p.id, settings.width * view.t.scale)}
      <div
        class="sheet"
        style:left="{p.slot * settings.width}px"
        style:width="{settings.width}px"
        style:height="{settings.height}px"
      >
        {#if url}<img src={url} alt={tr('Page {0}', pageIds.indexOf(p.id) + 1)} draggable="false" />{/if}
      </div>
    {/each}
  </div>

  <div class="bar" role="toolbar" aria-label={tr('Reader controls')}>
    <IconButton
      icon={rtl ? ChevronRight : ChevronLeft}
      label={tr('Previous')}
      disabled={!stepReader(pos, -1, count, framesOf)}
      onclick={() => go(-1)}
    />
    <span class="label" aria-live="polite">{label}</span>
    <IconButton
      icon={rtl ? ChevronLeft : ChevronRight}
      label={tr('Next')}
      disabled={!stepReader(pos, 1, count, framesOf)}
      onclick={() => go(1)}
    />
    <span class="sep"></span>
    <IconButton
      icon={mode === 'double' ? File : BookOpen}
      label={mode === 'double' ? tr('Single pages (D)') : tr('Two-page spreads (D)')}
      onclick={() => setMode(mode === 'double' ? 'single' : 'double')}
    />
    <IconButton
      icon={ScanSearch}
      label={tr('Guided view, panel by panel (G)')}
      active={guided}
      onclick={toggleGuided}
    />
    <IconButton icon={X} label={tr('Close reader (Esc)')} onclick={close} />
  </div>
</div>

<style>
  .reader {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    overflow: hidden;
    background: var(--color-reader-backdrop);
    outline: none;
    touch-action: none;
    user-select: none;
  }
  .stage {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    transition: transform 0.35s ease;
  }
  .sheet {
    position: absolute;
    top: 0;
    background: var(--color-paper);
    box-shadow: var(--shadow-lg);
  }
  .sheet img {
    display: block;
    width: 100%;
    height: 100%;
  }
  .bar {
    position: absolute;
    left: 50%;
    bottom: var(--space-8);
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5);
    border-radius: var(--radius-full);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg);
    opacity: 0;
    transition: opacity 0.25s;
  }
  .reader.awake .bar,
  .bar:focus-within,
  .bar:hover {
    opacity: 1;
  }
  .label {
    min-width: 150px;
    text-align: center;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .sep {
    width: 1px;
    height: 18px;
    background: var(--color-border);
  }
  @media (prefers-reduced-motion: reduce) {
    .stage {
      transition: none;
    }
  }
</style>
