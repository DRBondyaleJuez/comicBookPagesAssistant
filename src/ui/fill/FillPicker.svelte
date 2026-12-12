<script lang="ts" module>
  export type FillKind = 'none' | 'color' | 'gradient' | 'image' | 'tone';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { tr, tx } from '@ui/i18n';
  import ImageIcon from '@lucide/svelte/icons/image';
  import { setFill, type FillTarget } from '@core/commands';
  import { createGradient, fillSampleColor, opaqueColor } from '@core/fill';
  import {
    createImageFill,
    type AssetRef,
    type Fill,
    type PageId,
    type SfxFill,
    type Tone,
  } from '@core/model';
  import { ColorPicker } from '../components';
  import ToneControls from '../fx/ToneControls.svelte';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import FadeControls from './FadeControls.svelte';
  import GradientEditor from './GradientEditor.svelte';

  interface Props {
    pageId: PageId;
    /** What gets the fill; with several, the first one's fill is shown. */
    targets: FillTarget[];
    fill: Fill | SfxFill;
    kinds?: FillKind[];
    /** Label of the solid color. */
    colorLabel?: string;
    /** Replaces the Image tab (SFX tile an image instead of framing it). */
    imageTab?: Snippet;
  }
  let {
    pageId,
    targets,
    fill,
    kinds = ['none', 'color', 'gradient', 'image', 'tone'],
    colorLabel = 'Fill color',
    imageTab,
  }: Props = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const manager = getAssetManager();
  const id = $props.id();

  const LABELS: Record<FillKind, string> = {
    none: 'None',
    color: 'Solid',
    gradient: 'Gradient',
    image: 'Image',
    tone: 'Tone',
  };
  const key = $derived(targets.map((t) => (t.kind === 'background' ? pageId : t.id)).join());

  function set(next: Fill, merge?: string) {
    doc.run(setFill, { pageId, targets, fill: next, merge: merge && `${merge}-${key}` });
  }

  const current = $derived<FillKind>(fill.type === 'pattern' ? 'image' : fill.type);
  /** The Image tab opened before an image was chosen (nothing changes until then). */
  let choosing = $state<string | null>(null);
  const tab = $derived<FillKind>(choosing === `${key}|${current}` ? 'image' : current);

  /** What each tab last held for this selection, so switching back and forth loses nothing. */
  const remembered: Partial<Record<FillKind, { key: string; fill: Fill }>> = {};
  const DEFAULT_TONE: Omit<Tone, 'background'> = {
    pattern: 'dots',
    lpi: 50,
    angle: 45,
    value: 0.2,
    color: '#17161c',
  };

  function choose(kind: FillKind) {
    if (kind === tab) return;
    if (fill.type !== 'pattern') remembered[fill.type] = { key, fill };
    if (kind === current) {
      choosing = null;
      return;
    }
    const before = remembered[kind];
    if (before?.key === key) {
      choosing = null;
      set(before.fill);
      return;
    }
    if (kind === 'image') {
      choosing = `${key}|${current}`;
      return;
    }
    choosing = null;
    const base =
      fill.type === 'tone'
        ? (fill.tone.background ?? '#ffffff')
        : fill.type === 'gradient'
          ? fill.stops[0]!.color
          : (fillSampleColor(fill) ?? '#ffffff');
    if (kind === 'none') set({ type: 'none' });
    else if (kind === 'color') set({ type: 'color', color: base });
    else if (kind === 'gradient') {
      const dark = '#17161c';
      set({ type: 'gradient', ...createGradient(base, opaqueColor(base) === dark ? '#ffffff' : dark) });
    } else {
      const background = fill.type === 'none' || fill.type === 'image' ? null : base;
      set({ type: 'tone', tone: { ...DEFAULT_TONE, background } });
    }
  }

  let buttons: HTMLButtonElement[] = $state([]);
  function onkeydown(e: KeyboardEvent, index: number) {
    const delta =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!delta) return;
    e.preventDefault();
    e.stopPropagation();
    const next = (index + delta + kinds.length) % kinds.length;
    choose(kinds[next]!);
    buttons[next]?.focus();
  }

  // The page shows handles for the radial gradient (or image fade) being edited.
  const single = $derived(targets.length === 1 ? targets[0]! : null);
  $effect(() => {
    if (!single || (tab !== 'gradient' && tab !== 'image')) return;
    const mine = { pageId, target: single };
    editor.fillTarget = mine;
    return () => {
      if (editor.fillTarget === mine) editor.fillTarget = null;
    };
  });

  const assets = $derived(Object.values(doc.project.assets));
  function pickImage(asset: AssetRef) {
    choosing = null;
    // Another image in the same frame keeps the framing; filters were made for the old one.
    set({
      type: 'image',
      image:
        fill.type === 'image'
          ? { ...fill.image, assetId: asset.id, adjustments: [] }
          : createImageFill(asset.id),
    });
  }
</script>

<div class="picker">
  <span class="label" id="{id}-label">{tr('Fill')}</span>
  <div class="kinds" role="radiogroup" aria-labelledby="{id}-label">
    {#each kinds as kind, i (kind)}
      <button
        bind:this={buttons[i]}
        type="button"
        role="radio"
        aria-checked={kind === tab}
        tabindex={kind === tab ? 0 : -1}
        onclick={() => choose(kind)}
        onkeydown={(e) => onkeydown(e, i)}
      >
        <span class="swatch {kind}" aria-hidden="true"></span>
        {tx(`${LABELS[kind]}||fill`)}
      </button>
    {/each}
  </div>

  {#if tab === 'color' && fill.type === 'color'}
    <ColorPicker
      alpha
      label={colorLabel}
      value={fill.color}
      onchange={(color) => set({ type: 'color', color }, 'fill-color')}
    />
  {:else if tab === 'gradient' && fill.type === 'gradient'}
    {#key key}
      <GradientEditor
        gradient={fill}
        handles={!!single}
        onchange={(gradient, merge) =>
          set({ ...gradient, type: 'gradient' }, merge && `fill-gradient-${merge}`)}
      />
    {/key}
  {:else if tab === 'tone' && fill.type === 'tone'}
    <ToneControls tone={fill.tone} onchange={(tone, merge) => set({ type: 'tone', tone }, merge)} />
  {:else if tab === 'image'}
    {#if imageTab}
      {@render imageTab()}
    {:else if assets.length}
      <div class="assets" role="group" aria-label={tr('Images in this project')}>
        {#each assets as asset (asset.id)}
          {@const url = manager.thumbnailUrl(asset.hash)}
          <button
            type="button"
            class="asset"
            aria-label={asset.name}
            title={asset.name}
            aria-pressed={fill.type === 'image' && fill.image.assetId === asset.id}
            onclick={() => pickImage(asset)}
          >
            {#if url}<img src={url} alt="" />{:else}<ImageIcon size={16} aria-hidden="true" />{/if}
          </button>
        {/each}
      </div>
      <!-- Each image has its own framing, so transparency is edited one at a time. -->
      {#if single && fill.type === 'image'}
        {@const image = fill.image}
        {#key key}
          <FadeControls
            {image}
            handles
            onchange={({ fade, ...rest }, merge) => {
              const next = { ...image, ...rest };
              if (fade === null) delete next.fade;
              else if (fade) next.fade = fade;
              set({ type: 'image', image: next }, merge && `fill-image-${merge}`);
            }}
          />
        {/key}
      {/if}
    {:else}
      <p class="hint">{tr('Import an image to use it here, or drop one on the page.')}</p>
    {/if}
  {/if}
</div>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .label {
    margin-bottom: calc(var(--space-2) * -1);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .kinds {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
  .kinds button {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-2) 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  .kinds button:hover {
    color: var(--color-text);
  }
  .kinds button[aria-checked='true'] {
    background: var(--color-surface-3);
    color: var(--color-text);
    font-weight: var(--weight-medium);
    box-shadow: var(--shadow-sm);
  }
  .kinds button:focus-visible,
  .asset:focus-visible {
    outline: var(--focus-width) solid var(--color-focus);
    outline-offset: -2px;
  }
  .swatch {
    width: 22px;
    height: 14px;
    border: 1px solid var(--color-text-subtle);
    border-radius: 3px;
  }
  .swatch.none {
    background: linear-gradient(
      to top right,
      transparent calc(50% - 1px),
      var(--color-danger) calc(50% - 1px) calc(50% + 1px),
      transparent calc(50% + 1px)
    );
  }
  .swatch.color {
    background: var(--color-text-muted);
  }
  .swatch.gradient {
    background: linear-gradient(to right, var(--color-text-muted), transparent);
  }
  .swatch.image {
    background:
      linear-gradient(to top right, var(--color-text-muted) 50%, transparent 50%) 0 100% / 100% 60% no-repeat,
      radial-gradient(circle at 75% 30%, var(--color-text-muted) 2px, transparent 2.5px);
  }
  .swatch.tone {
    background: radial-gradient(var(--color-text-muted) 1.2px, transparent 1.5px) 0 0 / 5px 5px;
  }
  .assets {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-3);
    max-height: 190px;
    overflow-y: auto;
  }
  .asset {
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  .asset[aria-pressed='true'] {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 1px var(--color-accent);
  }
  .asset img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--color-text-muted);
  }
</style>
