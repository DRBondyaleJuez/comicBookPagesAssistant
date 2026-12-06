<script lang="ts">
  import Crop from '@lucide/svelte/icons/crop';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Wand from '@lucide/svelte/icons/wand-sparkles';
  import ImageIcon from '@lucide/svelte/icons/image';
  import { dpiQuality, effectiveDpi, imageTargetFrame, LOW_DPI } from '@core/assets';
  import { setImageFill, updateImageFill } from '@core/commands';
  import type { BlendMode, ImageFill, ImageTarget, PageId } from '@core/model';
  import { Button, Panel, Select, Slider } from '../components';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getElementActionsContext } from '../editor/elementActions';

  let { pageId, target, image }: { pageId: PageId; target: ImageTarget; image: ImageFill } = $props();

  const doc = getDocumentContext();
  const actions = getElementActionsContext();
  const manager = getAssetManager();

  const settings = $derived(doc.project.settings);
  const asset = $derived(doc.project.assets[image.assetId]);
  const frame = $derived(imageTargetFrame(doc.project, pageId, target));
  const dpi = $derived(
    asset && frame ? effectiveDpi(asset, { frame: frame.frame, scale: image.scale }) : null,
  );
  const quality = $derived(dpi === null ? null : dpiQuality(dpi, settings));
  const key = $derived(target.kind === 'background' ? 'background' : target.id);

  const BLENDS: { value: BlendMode; label: string }[] = [
    { value: 'normal', label: 'Normal' },
    { value: 'multiply', label: 'Multiply' },
    { value: 'screen', label: 'Screen' },
    { value: 'overlay', label: 'Overlay' },
    { value: 'darken', label: 'Darken' },
    { value: 'lighten', label: 'Lighten' },
    { value: 'soft-light', label: 'Soft light' },
    { value: 'hard-light', label: 'Hard light' },
    { value: 'luminosity', label: 'Luminosity' },
  ];

  function patch(p: Partial<ImageFill>, merge?: string) {
    doc.run(updateImageFill, { pageId, target, patch: p, merge: merge && `${merge}-${key}` });
  }
</script>

<Panel title="Image">
  <div class="stack">
    <div class="asset">
      <div class="thumb">
        {#if asset && manager.thumbnailUrl(asset.hash)}
          <img src={manager.thumbnailUrl(asset.hash)} alt="" />
        {:else}
          <ImageIcon size={18} aria-hidden="true" />
        {/if}
      </div>
      <div class="info">
        <span class="name">{asset?.name ?? 'Missing image'}</span>
        {#if asset}<span class="meta">{asset.width} × {asset.height} px</span>{/if}
      </div>
    </div>
    {#if dpi !== null}
      <p class="dpi {quality}" role="status">
        <strong>{Math.round(dpi)} DPI</strong> at this size
        {#if quality === 'low'}· too low for print (under {LOW_DPI}){:else if quality === 'fair'}· below the
          project's
          {settings.dpi}{/if}
      </p>
    {/if}
    <Slider
      label="Image opacity"
      min={0}
      max={1}
      step={0.01}
      precision={2}
      defaultValue={1}
      value={image.opacity}
      oninput={(opacity) => patch({ opacity }, 'opacity')}
      onchange={(opacity) => patch({ opacity }, 'opacity')}
    />
    <Select
      label="Image blend mode"
      value={image.blendMode}
      options={BLENDS}
      onchange={(blendMode) => patch({ blendMode })}
    />
    <div class="buttons">
      <Button icon={Crop} size="sm" onclick={() => actions.startCrop(target)}>Crop…</Button>
      <Button icon={Wand} size="sm" disabled title="Filters and color tools arrive with the image editor">
        Edit image…
      </Button>
      <Button
        icon={Trash2}
        size="sm"
        variant="ghost"
        onclick={() => doc.run(setImageFill, { pageId, target, image: null })}
      >
        Remove image
      </Button>
    </div>
  </div>
</Panel>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .asset {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .thumb {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    overflow: hidden;
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    color: var(--color-text-subtle);
  }
  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta,
  .dpi {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .dpi {
    margin: 0;
  }
  .dpi strong {
    color: var(--color-text);
  }
  .dpi.fair strong {
    color: var(--color-warning);
  }
  .dpi.low strong {
    color: var(--color-danger);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
</style>
