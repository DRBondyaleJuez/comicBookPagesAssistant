<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { BUILT_IN_PRESETS, cloneAdjustments, type StackPreset } from '@core/imaging';
  import type { Adjustment } from '@core/model';
  import { getImagingPipeline } from '@services/imaging';
  import { Button, IconButton } from '../components';
  import { getPresetLibrary } from '../stores/presets.svelte';

  interface Props {
    /** The full image; thumbnails are rendered from a small copy. */
    source: ImageBitmap | null;
    hash: string;
    adjustments: Adjustment[];
    onapply: (adjustments: Adjustment[]) => void;
  }

  let { source, hash, adjustments, onapply }: Props = $props();

  const library = getPresetLibrary();
  const pipeline = getImagingPipeline();
  void library.load();

  const THUMB = 96;
  let thumb = $state.raw<ImageBitmap | null>(null);
  let name = $state('');

  $effect(() => {
    if (!source) return;
    const k = Math.min(1, THUMB / Math.max(source.width, source.height));
    let made: ImageBitmap | null = null;
    void createImageBitmap(source, {
      resizeWidth: Math.max(1, Math.round(source.width * k)),
      resizeHeight: Math.max(1, Math.round(source.height * k)),
      resizeQuality: 'medium',
      premultiplyAlpha: 'none',
    }).then((b) => (thumb = made = b));
    return () => made?.close();
  });

  // Thumbnails render one at a time so opening the tab stays responsive.
  let chain: Promise<void> = Promise.resolve();
  function preview(canvas: HTMLCanvasElement, preset: StackPreset) {
    let alive = true;
    const draw = (small: ImageBitmap | null) => {
      if (!small || !source) return;
      chain = chain.then(async () => {
        if (!alive) return;
        try {
          const out = await pipeline.renderUncached({
            hash: `${hash}#thumb`,
            source: small,
            adjustments: preset.adjustments,
            width: small.width,
            height: small.height,
            sourceWidth: source!.width,
          });
          if (!alive) return;
          canvas.width = small.width;
          canvas.height = small.height;
          const ctx = canvas.getContext('2d')!;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(out, 0, 0);
          if (out !== small) out.close();
        } catch {
          // Leave the tile blank.
        }
      });
    };
    $effect(() => draw(thumb));
    return { destroy: () => (alive = false) };
  }

  function save() {
    if (!name.trim() || !adjustments.length) return;
    library.save(name, adjustments);
    name = '';
  }
</script>

{#snippet tile(preset: StackPreset)}
  <li class="tile">
    <button
      type="button"
      class="apply"
      aria-label={tr('Apply preset {0}', tx(preset.name))}
      onclick={() => onapply(cloneAdjustments(preset.adjustments))}
    >
      <span class="thumb"><canvas use:preview={preset}></canvas></span>
      <span class="name">{tx(preset.name)}</span>
    </button>
    {#if !preset.builtIn}
      <span class="delete">
        <IconButton
          icon={Trash2}
          size="sm"
          label={tr('Delete preset {0}', preset.name)}
          onclick={() => library.remove(preset.id)}
        />
      </span>
    {/if}
  </li>
{/snippet}

<div class="presets">
  <form
    class="save"
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <label class="visually-hidden" for="preset-name">{tr('Preset name')}</label>
    <input id="preset-name" bind:value={name} maxlength="80" placeholder={tr('Name this look…')} />
    <Button icon={BookmarkPlus} size="sm" type="submit" disabled={!name.trim() || !adjustments.length}>
      {tr('Save')}
    </Button>
  </form>

  {#if library.presets.length}
    <h3>{tr('My presets')}</h3>
    <ul class="grid" aria-label={tr('My presets')}>
      {#each library.presets as preset (preset.id)}{@render tile(preset)}{/each}
    </ul>
  {/if}
  <h3>{tr('Built in')}</h3>
  <ul class="grid" aria-label={tr('Built-in presets')}>
    {#each BUILT_IN_PRESETS as preset (preset.id)}{@render tile(preset)}{/each}
  </ul>
</div>

<style>
  .presets {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .save {
    display: flex;
    gap: var(--space-3);
  }
  input {
    flex: 1;
    min-width: 0;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
  }
  input:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -1px;
  }
  h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-muted);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tile {
    position: relative;
  }
  .apply {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
  .apply:hover {
    border-color: var(--color-border-strong);
  }
  .apply:focus-visible {
    outline: 2px solid var(--color-focus);
  }
  .thumb {
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    border-radius: var(--radius-sm);
    background: repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 /
      10px 10px;
    overflow: hidden;
  }
  canvas {
    max-width: 100%;
    max-height: 100%;
  }
  .name {
    overflow: hidden;
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .delete {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
  }
</style>
