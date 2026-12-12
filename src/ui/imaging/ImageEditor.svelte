<script lang="ts">
  import { tr } from '@ui/i18n';
  import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import Copy from '@lucide/svelte/icons/copy';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import PackagePlus from '@lucide/svelte/icons/package-plus';
  import ZoomIn from '@lucide/svelte/icons/zoom-in';
  import ZoomOut from '@lucide/svelte/icons/zoom-out';
  import { untrack } from 'svelte';
  import { imageTargetFill } from '@core/assets';
  import { setImageAdjustments } from '@core/commands';
  import {
    adjustmentsKey,
    cloneAdjustments,
    colorKeys,
    createAdjustment,
    histogram,
    MAX_KEYS,
    rgbToHex,
    type Histogram as HistogramData,
    type ParamValue,
  } from '@core/imaging';
  import type { Adjustment, AdjustmentId, AdjustmentType } from '@core/model';
  import { getImagingPipeline } from '@services/imaging';
  import { Button, IconButton, Modal, Tabs, toasts } from '../components';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import AdjustmentStack from './AdjustmentStack.svelte';
  import Histogram from './Histogram.svelte';
  import PresetGrid from './PresetGrid.svelte';
  import type { Picking } from './picking';

  /** Long side of the copy the eyedropper reads, and of the histogram sample. */
  const PICK_MAX = 1200;
  const HIST_MAX = 256;
  /** Most pixels a preview render may have. */
  const RENDER_MAX_PIXELS = 6_000_000;
  const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const manager = getAssetManager();
  const pipeline = getImagingPipeline();

  const session = editor.imageEdit!;
  const startFill = imageTargetFill(doc.project, session.pageId, session.target);
  const start = startFill?.type === 'image' ? startFill.image : null;
  const asset = start ? doc.project.assets[start.assetId] : undefined;

  let open = $state(true);
  const initial: Adjustment[] = structuredClone(start?.adjustments ?? []);
  let draft = $state.raw<Adjustment[]>(initial);
  let expanded = $state<AdjustmentId[]>(initial[0] ? [initial[0].id] : []);
  let picking = $state.raw<Picking | null>(null);
  let tab = $state<'stack' | 'presets'>('stack');
  let maskView = $state(false);
  let compare = $state(false);
  let split = $state(50);
  let busy = $state(false);
  let hist = $state.raw<HistogramData | null>(null);

  let source = $state.raw<ImageBitmap | null>(null);
  let original: ImageData | null = null;
  let canvas: HTMLCanvasElement | undefined = $state();
  let before: HTMLCanvasElement | undefined = $state();
  let frame: HTMLDivElement | undefined = $state();

  const changed = $derived(adjustmentsKey(draft) !== adjustmentsKey(start?.adjustments ?? []));
  const hasTransparency = $derived(draft.some((a) => a.enabled && a.type === 'colorToTransparent'));

  // Zoom: 'fit' follows the stage size; a number is screen px per image px.
  let stageW = $state(0);
  let stageH = $state(0);
  let zoom = $state<'fit' | number>('fit');
  const img = $derived(source ? { width: source.width, height: source.height } : { width: 1, height: 1 });
  /** The stage's padding on both sides, plus room for scrollbars. */
  const STAGE_INSET = 72;
  const fitScale = $derived(
    Math.max(0.01, Math.min((stageW - STAGE_INSET) / img.width, (stageH - STAGE_INSET) / img.height) || 1),
  );
  const scale = $derived(zoom === 'fit' ? fitScale : zoom);
  const display = $derived({ width: img.width * scale, height: img.height * scale });
  const renderSize = $derived.by(() => {
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    let k = Math.min(1, scale * dpr || 1);
    const pixels = img.width * img.height * k * k;
    if (pixels > RENDER_MAX_PIXELS) k *= Math.sqrt(RENDER_MAX_PIXELS / pixels);
    return {
      width: Math.max(1, Math.round(img.width * k)),
      height: Math.max(1, Math.round(img.height * k)),
    };
  });

  function zoomTo(next: number) {
    zoom = Math.min(ZOOMS.at(-1)!, Math.max(ZOOMS[0]!, next));
  }
  function zoomStep(dir: 1 | -1) {
    const s = scale;
    const target = dir > 0 ? ZOOMS.find((z) => z > s * 1.01) : ZOOMS.findLast((z) => z < s / 1.01);
    zoomTo(target ?? s);
  }
  function onwheel(e: WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoomTo(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
  }

  // Decode the full image once, plus a smaller copy for the eyedropper.
  $effect(() => {
    if (!asset) return;
    let cancelled = false;
    void manager.decode(asset.hash).then((bitmap) => {
      if (!bitmap || cancelled) return bitmap?.close();
      const k = Math.min(1, PICK_MAX / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * k));
      const height = Math.max(1, Math.round(bitmap.height * k));
      const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bitmap, 0, 0, width, height);
      original = ctx.getImageData(0, 0, width, height);
      source = bitmap;
    });
    return () => {
      cancelled = true;
      source?.close();
    };
  });

  // The "before" side of the comparison.
  $effect(() => {
    const { width, height } = renderSize;
    if (!before || !source) return;
    before.width = width;
    before.height = height;
    const ctx = before.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
  });

  // Re-render the preview when anything it shows changes; only the newest request waits.
  let rendering = false;
  let queued = false;
  $effect(() => {
    void draft;
    void maskView;
    void renderSize;
    if (source && canvas) untrack(schedule);
  });

  function schedule() {
    if (rendering) {
      queued = true;
      return;
    }
    rendering = true;
    queued = false;
    void paint().finally(() => {
      rendering = false;
      if (queued) schedule();
    });
  }

  async function paint() {
    if (!source || !canvas || !asset) return;
    const { width, height } = renderSize;
    let bitmap: ImageBitmap;
    try {
      bitmap = await pipeline.renderUncached({
        hash: asset.hash,
        source,
        adjustments: draft,
        width,
        height,
        sourceWidth: source.width,
      });
    } catch {
      return;
    }
    if (!canvas) return;
    hist = sampleHistogram(bitmap);
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    if (bitmap !== source) bitmap.close();
    if (maskView) {
      const px = ctx.getImageData(0, 0, width, height);
      const d = px.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = d[i + 1] = d[i + 2] = d[i + 3]!;
        d[i + 3] = 255;
      }
      ctx.putImageData(px, 0, 0);
    }
  }

  function sampleHistogram(bitmap: ImageBitmap): HistogramData {
    const k = Math.min(1, HIST_MAX / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * k));
    const h = Math.max(1, Math.round(bitmap.height * k));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    return histogram({ width: w, height: h, data: ctx.getImageData(0, 0, w, h).data });
  }

  // Stack editing
  function setParams(id: AdjustmentId, params: Record<string, ParamValue>) {
    draft = draft.map((a) => (a.id === id ? { ...a, params: { ...a.params, ...params } } : a));
  }
  function add(type: AdjustmentType) {
    const adj = createAdjustment(type);
    draft = [...draft, adj];
    expanded = [...expanded, adj.id];
    tab = 'stack';
    if (type === 'colorToTransparent') picking = { adjustmentId: adj.id, action: 'add' };
    else if (type === 'selectiveColor') picking = { adjustmentId: adj.id, action: 'param', key: 'color' };
  }
  function replaceStack(list: Adjustment[]) {
    draft = list;
    expanded = list.slice(0, 1).map((a) => a.id);
    picking = null;
  }
  function copyStack() {
    editor.adjustmentClipboard = $state.snapshot(draft) as Adjustment[];
    toasts.show(`Copied ${draft.length} ${draft.length === 1 ? 'adjustment' : 'adjustments'}`);
  }
  function pasteStack() {
    if (editor.adjustmentClipboard) replaceStack(cloneAdjustments(editor.adjustmentClipboard));
  }

  // Eyedropper
  const seeds = $derived.by(() => {
    const out: { x: number; y: number; color: string }[] = [];
    for (const a of draft) {
      if (a.type !== 'colorToTransparent' || !expanded.includes(a.id)) continue;
      for (const k of colorKeys(a)) {
        if (k.mode !== 'contiguous') continue;
        for (let i = 0; i + 1 < k.seeds.length; i += 2) {
          out.push({ x: k.seeds[i]!, y: k.seeds[i + 1]!, color: k.color });
        }
      }
    }
    return out;
  });

  function pick(e: MouseEvent) {
    if (!picking || !original || !frame) return;
    const r = frame.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const ny = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    const x = Math.min(original.width - 1, Math.floor(nx * original.width));
    const y = Math.min(original.height - 1, Math.floor(ny * original.height));
    const i = (y * original.width + x) * 4;
    const d = original.data;
    const color = rgbToHex([d[i]! / 255, d[i + 1]! / 255, d[i + 2]! / 255]);
    const seed = [Math.round(nx * 1e4) / 1e4, Math.round(ny * 1e4) / 1e4];
    const p = picking;
    const adj = draft.find((a) => a.id === p.adjustmentId);
    if (!adj) return;
    if (p.action === 'param') {
      setParams(adj.id, { [p.key]: color });
      picking = null;
      return;
    }
    const keys = colorKeys(adj);
    if (p.action === 'add') {
      if (keys.length >= MAX_KEYS) return;
      keys.push({ color, tolerance: 12, softness: 8, mode: 'global', seeds: seed });
      picking = null;
    } else if (keys[p.index]) {
      const k = keys[p.index]!;
      if (p.action === 'color') {
        keys[p.index] = { ...k, color, seeds: k.mode === 'contiguous' ? seed : k.seeds };
        picking = null;
      } else {
        // Stay in seed mode so several areas can be clicked in a row.
        keys[p.index] = { ...k, seeds: [...k.seeds, ...seed] };
      }
    }
    setParams(adj.id, { keys: keys as unknown as ParamValue });
  }

  // Before / after divider
  function dragSplit(e: PointerEvent) {
    if (!frame) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = frame!.getBoundingClientRect();
      split = Math.min(100, Math.max(0, ((ev.clientX - r.left) / r.width) * 100));
    };
    move(e);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  function splitKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 10 : 2;
    if (e.key === 'ArrowLeft') split = Math.max(0, split - step);
    else if (e.key === 'ArrowRight') split = Math.min(100, split + step);
    else return;
    e.preventDefault();
  }

  // Escape cancels picking before it closes the dialog.
  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && picking) {
      e.preventDefault();
      e.stopPropagation();
      picking = null;
    }
  }

  // Closing
  function close() {
    open = false;
    editor.imageEdit = null;
  }
  function apply() {
    if (changed) {
      doc.run(setImageAdjustments, {
        pageId: session.pageId,
        target: session.target,
        adjustments: $state.snapshot(draft) as Adjustment[],
        label: 'Edit image',
      });
    }
    close();
  }
  async function bake() {
    busy = true;
    const ref = await manager.bake(
      doc,
      session.pageId,
      session.target,
      $state.snapshot(draft) as Adjustment[],
    );
    busy = false;
    if (ref) close();
  }
</script>

<Modal
  bind:open
  title={asset ? tr('Edit image · {0}', asset.name) : tr('Edit image')}
  width="1240px"
  onclose={close}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="editor" onkeydowncapture={onkeydown}>
    <div class="stage">
      <div class="toolbar">
        <IconButton
          icon={Columns2}
          size="sm"
          label={tr('Compare before and after')}
          active={compare}
          onclick={() => (compare = !compare)}
        />
        <IconButton
          icon={maskView ? EyeOff : Eye}
          size="sm"
          label={maskView ? tr('Show the image') : tr('Show the transparency mask')}
          active={maskView}
          onclick={() => (maskView = !maskView)}
        />
        <span class="hint" role="status">
          {#if picking?.action === 'seed'}
            {tr('Click the areas to clear. Press Esc or the button again when done.')}
          {:else if picking}
            {tr('Click the image to pick a color (Esc cancels).')}
          {:else if maskView}
            {tr('Mask view: white is kept, black is transparent.')}
          {:else}
            {img.width} × {img.height} px
          {/if}
        </span>
        <span class="spacer"></span>
        <IconButton icon={ZoomOut} size="sm" label={tr('Zoom out')} onclick={() => zoomStep(-1)} />
        <button
          type="button"
          class="zoom"
          title={zoom === 'fit' ? tr('Show actual pixels') : tr('Fit to the window')}
          onclick={() => (zoom = zoom === 'fit' ? 1 : 'fit')}
        >
          {zoom === 'fit' ? tr('Fit') : `${Math.round(scale * 100)}%`}
        </button>
        <IconButton icon={ZoomIn} size="sm" label={tr('Zoom in')} onclick={() => zoomStep(1)} />
      </div>
      <div
        class="preview"
        class:picking={!!picking}
        bind:clientWidth={stageW}
        bind:clientHeight={stageH}
        {onwheel}
      >
        {#if !source}<p class="loading">{tr('Loading image…')}</p>{/if}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div
          class="frame"
          class:checker={!maskView}
          bind:this={frame}
          style:width={`${display.width}px`}
          style:height={`${display.height}px`}
          onclick={pick}
        >
          {#if compare}<canvas class="before" bind:this={before} aria-label={tr('Original image')}
            ></canvas>{/if}
          <canvas
            class="after"
            bind:this={canvas}
            aria-label={tr('Image preview')}
            style:clip-path={compare ? `inset(0 0 0 ${split}%)` : 'none'}
          ></canvas>
          {#each seeds as s, i (i)}
            <span class="seed" style:left={`${s.x * 100}%`} style:top={`${s.y * 100}%`} style:--seed={s.color}
            ></span>
          {/each}
          {#if compare}
            <span class="badge left">{tr('Before')}</span>
            <span class="badge right">{tr('After')}</span>
            <div
              class="divider"
              style:left={`${split}%`}
              role="slider"
              tabindex="0"
              aria-label={tr('Before and after divider')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(split)}
              onpointerdown={dragSplit}
              onclick={(e) => e.stopPropagation()}
              onkeydown={splitKey}
            >
              <span class="knob"></span>
            </div>
          {/if}
        </div>
      </div>
    </div>

    <aside class="side">
      <Histogram data={hist} />
      <div class="side-head">
        <Tabs
          tabs={[
            { id: 'stack', label: tr('Adjustments') },
            { id: 'presets', label: tr('Presets') },
          ]}
          bind:value={tab}
          label={tr('Image editor sections')}
        />
        <span class="spacer"></span>
        <IconButton
          icon={Copy}
          size="sm"
          label={tr('Copy adjustments')}
          disabled={!draft.length}
          onclick={copyStack}
        />
        <IconButton
          icon={ClipboardPaste}
          size="sm"
          label={tr('Paste adjustments')}
          disabled={!editor.adjustmentClipboard}
          onclick={pasteStack}
        />
      </div>
      <div class="side-body">
        {#if tab === 'stack'}
          <AdjustmentStack
            adjustments={draft}
            {picking}
            {expanded}
            onchange={(list) => (draft = list)}
            onadd={add}
            onpick={(p) => (picking = p)}
            onexpand={(ids) => (expanded = ids)}
          />
        {:else if asset}
          <PresetGrid
            {source}
            hash={asset.hash}
            adjustments={draft}
            onapply={(list) => {
              replaceStack(list);
              tab = 'stack';
            }}
          />
        {/if}
      </div>
    </aside>
  </div>

  {#snippet footer()}
    <Button
      icon={PackagePlus}
      variant="ghost"
      disabled={busy || !draft.length}
      title={hasTransparency
        ? tr('Saves the result as a new PNG with transparency and uses it here')
        : tr('Saves the result as a new image and uses it here')}
      onclick={bake}
    >
      {tr('Bake to new asset')}
    </Button>
    <span class="spacer"></span>
    <Button variant="secondary" onclick={close}>{tr('Cancel')}</Button>
    <Button variant="primary" disabled={busy} onclick={apply}>{tr('Apply')}</Button>
  {/snippet}
</Modal>

<style>
  .editor {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 340px;
    gap: var(--space-6);
    height: min(760px, calc(100vh - 220px));
  }
  .stage {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
    min-width: 0;
  }
  .toolbar,
  .side-head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .hint {
    margin-left: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .spacer {
    flex: 1;
  }
  .zoom {
    min-width: 52px;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .preview {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    padding: var(--space-8);
    border-radius: var(--radius-lg);
    background: var(--color-backdrop);
    overflow: auto;
  }
  .loading {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    color: var(--color-text-muted);
  }
  .frame {
    position: relative;
    flex: none;
    margin: auto;
    background: var(--color-ink);
  }
  .frame.checker {
    background: repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 /
      16px 16px;
  }
  canvas {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
  }
  .picking .frame {
    cursor: crosshair;
  }
  .seed {
    position: absolute;
    width: 12px;
    height: 12px;
    margin: -6px 0 0 -6px;
    border: 2px solid var(--color-mask-seed);
    border-radius: var(--radius-full);
    background: var(--seed);
    box-shadow: var(--shadow-sm);
    pointer-events: none;
  }
  .badge {
    position: absolute;
    top: var(--space-3);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--color-overlay);
    color: var(--color-paper);
    font-size: var(--text-xs);
    pointer-events: none;
  }
  .badge.left {
    left: var(--space-3);
  }
  .badge.right {
    right: var(--space-3);
  }
  .divider {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 16px;
    margin-left: -8px;
    cursor: ew-resize;
    touch-action: none;
  }
  .divider::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 7px;
    width: 2px;
    background: var(--color-paper);
    box-shadow: var(--shadow-sm);
  }
  .knob {
    position: absolute;
    top: 50%;
    left: 0;
    width: 16px;
    height: 28px;
    margin-top: -14px;
    border-radius: var(--radius-full);
    background: var(--color-paper);
    box-shadow: var(--shadow-md);
  }
  .divider:focus-visible .knob {
    outline: 2px solid var(--color-focus);
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-height: 0;
  }
  .side-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding-right: var(--space-2);
  }
</style>
