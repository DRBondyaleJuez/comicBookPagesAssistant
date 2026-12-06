<script lang="ts">
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import PackagePlus from '@lucide/svelte/icons/package-plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { untrack } from 'svelte';
  import { imageTargetFill } from '@core/assets';
  import { setImageAdjustments } from '@core/commands';
  import {
    ADJUSTMENT_DEFS,
    adjustmentsKey,
    colorKeys,
    createAdjustment,
    MAX_KEYS,
    rgbToHex,
    type ParamValue,
  } from '@core/imaging';
  import type { Adjustment, AdjustmentId, AdjustmentType } from '@core/model';
  import { getImagingPipeline } from '@services/imaging';
  import { Button, IconButton, Modal, Select, Toggle } from '../components';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import AdjustmentControls from './AdjustmentControls.svelte';
  import type { Picking } from './picking';

  /** Largest preview, in image pixels. */
  const PREVIEW_MAX = { width: 960, height: 680 };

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
  let expanded = $state<AdjustmentId | null>(initial[0]?.id ?? null);
  let picking = $state.raw<Picking | null>(null);
  let maskView = $state(false);
  let busy = $state(false);

  let source = $state.raw<ImageBitmap | null>(null);
  let original: ImageData | null = null;
  let size = $state({ width: 1, height: 1 });
  let canvas: HTMLCanvasElement | undefined = $state();

  const changed = $derived(adjustmentsKey(draft) !== adjustmentsKey(start?.adjustments ?? []));
  const hasTransparency = $derived(draft.some((a) => a.enabled && a.type === 'colorToTransparent'));

  // Decode the full image once, plus its preview-size pixels for the eyedropper.
  $effect(() => {
    if (!asset) return;
    let cancelled = false;
    void manager.decode(asset.hash).then((bitmap) => {
      if (!bitmap || cancelled) return bitmap?.close();
      const k = Math.min(1, PREVIEW_MAX.width / bitmap.width, PREVIEW_MAX.height / bitmap.height);
      const width = Math.max(1, Math.round(bitmap.width * k));
      const height = Math.max(1, Math.round(bitmap.height * k));
      const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bitmap, 0, 0, width, height);
      original = ctx.getImageData(0, 0, width, height);
      size = { width, height };
      source = bitmap;
    });
    return () => {
      cancelled = true;
      source?.close();
    };
  });

  // Re-render the preview when the stack changes; only the newest request waits.
  let rendering = false;
  let queued = false;
  $effect(() => {
    void draft;
    void maskView;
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
    const { width, height } = size;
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
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    if (bitmap !== source) bitmap.close();
    if (maskView) {
      const img = ctx.getImageData(0, 0, width, height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = d[i + 1] = d[i + 2] = d[i + 3]!;
        d[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
  }

  // Stack editing
  function replace(id: AdjustmentId, fn: (a: Adjustment) => Adjustment) {
    draft = draft.map((a) => (a.id === id ? fn(a) : a));
  }
  function setParams(id: AdjustmentId, params: Record<string, ParamValue>) {
    replace(id, (a) => ({ ...a, params: { ...a.params, ...params } }));
  }
  function add(type: AdjustmentType) {
    const adj = createAdjustment(type);
    draft = [...draft, adj];
    expanded = adj.id;
    if (type === 'colorToTransparent') picking = { adjustmentId: adj.id, action: 'add' };
    else if (type === 'selectiveColor') picking = { adjustmentId: adj.id, action: 'param', key: 'color' };
  }
  function remove(id: AdjustmentId) {
    draft = draft.filter((a) => a.id !== id);
    if (picking?.adjustmentId === id) picking = null;
  }

  const addOptions = [
    { value: '', label: 'Add adjustment…' },
    ...Object.values(ADJUSTMENT_DEFS).map((d) => ({ value: d!.type, label: d!.label })),
  ];

  // Eyedropper
  const seeds = $derived.by(() => {
    const out: { x: number; y: number; color: string }[] = [];
    for (const a of draft) {
      if (a.type !== 'colorToTransparent' || a.id !== expanded) continue;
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
    if (!picking || !original || !canvas) return;
    const r = canvas.getBoundingClientRect();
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

<Modal bind:open title={asset ? `Edit image · ${asset.name}` : 'Edit image'} width="1180px" onclose={close}>
  <div class="editor">
    <div class="stage">
      <div class="toolbar">
        <IconButton
          icon={maskView ? EyeOff : Eye}
          size="sm"
          label={maskView ? 'Show the image' : 'Show the transparency mask'}
          active={maskView}
          onclick={() => (maskView = !maskView)}
        />
        <span class="hint" role="status">
          {#if picking?.action === 'seed'}
            Click the areas to clear. Press the button again when done.
          {:else if picking}
            Click the image to pick a color.
          {:else if maskView}
            Mask view: white is kept, black is transparent.
          {:else}
            {size.width} × {size.height} px preview
          {/if}
        </span>
      </div>
      <div class="preview" class:picking={!!picking}>
        {#if !source}<p class="loading">Loading image…</p>{/if}
        <div class="frame" class:checker={!maskView} style:aspect-ratio={`${size.width} / ${size.height}`}>
          <canvas
            bind:this={canvas}
            aria-label="Image preview"
            onclick={pick}
            onkeydown={(e) => e.key === 'Escape' && picking && (e.stopPropagation(), (picking = null))}
          ></canvas>
          {#each seeds as s, i (i)}
            <span class="seed" style:left={`${s.x * 100}%`} style:top={`${s.y * 100}%`} style:--seed={s.color}
            ></span>
          {/each}
        </div>
      </div>
    </div>

    <aside class="side">
      {#key draft.length}
        <Select
          label="Add adjustment"
          hideLabel
          value=""
          options={addOptions}
          onchange={(type) => type && add(type as AdjustmentType)}
        />
      {/key}
      <ol class="stack" aria-label="Adjustments">
        {#each draft as adj (adj.id)}
          {@const def = ADJUSTMENT_DEFS[adj.type]}
          <li class="step" class:off={!adj.enabled}>
            <div class="step-head">
              <button
                type="button"
                class="title"
                aria-expanded={expanded === adj.id}
                onclick={() => (expanded = expanded === adj.id ? null : adj.id)}
              >
                {def?.label ?? adj.type}
              </button>
              <Toggle
                label={`${def?.label ?? adj.type} on`}
                hideLabel
                checked={adj.enabled}
                onchange={(enabled) => replace(adj.id, (a) => ({ ...a, enabled }))}
              />
              <IconButton
                icon={Trash2}
                size="sm"
                label={`Remove ${def?.label ?? adj.type}`}
                onclick={() => remove(adj.id)}
              />
            </div>
            {#if expanded === adj.id}
              <AdjustmentControls
                adjustment={adj}
                {picking}
                onchange={(params) => setParams(adj.id, params)}
                onpick={(p) => (picking = p)}
              />
            {/if}
          </li>
        {:else}
          <li class="empty">No adjustments yet. Add one above; the original image is never changed.</li>
        {/each}
      </ol>
    </aside>
  </div>

  {#snippet footer()}
    <Button
      icon={PackagePlus}
      variant="ghost"
      disabled={busy || !draft.length}
      title={hasTransparency
        ? 'Saves the result as a new PNG with transparency and uses it here'
        : 'Saves the result as a new image and uses it here'}
      onclick={bake}
    >
      Bake to new asset
    </Button>
    <span class="spacer"></span>
    <Button variant="secondary" onclick={close}>Cancel</Button>
    <Button variant="primary" disabled={busy} onclick={apply}>Apply</Button>
  {/snippet}
</Modal>

<style>
  .editor {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: var(--space-6);
    height: min(720px, calc(100vh - 220px));
  }
  .stage {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
  }
  .toolbar {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .hint {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .preview {
    position: relative;
    flex: 1;
    min-height: 0;
    display: grid;
    place-items: center;
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--color-backdrop);
    overflow: hidden;
  }
  .loading {
    position: absolute;
    color: var(--color-text-muted);
  }
  .frame {
    position: relative;
    max-width: 100%;
    max-height: 100%;
    background: var(--color-ink);
  }
  .frame.checker {
    background: repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 /
      16px 16px;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .picking canvas {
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
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-height: 0;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    overflow: auto;
    list-style: none;
  }
  .step {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }
  .step.off .title {
    color: var(--color-text-subtle);
  }
  .step-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .title {
    flex: 1;
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-text);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .empty {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .spacer {
    flex: 1;
  }
</style>
