<script lang="ts">
  import { tr } from '@ui/i18n';
  import FlipHorizontal2 from '@lucide/svelte/icons/flip-horizontal-2';
  import FlipVertical2 from '@lucide/svelte/icons/flip-vertical-2';
  import ImageIcon from '@lucide/svelte/icons/image';
  import Scissors from '@lucide/svelte/icons/scissors';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Wand from '@lucide/svelte/icons/wand-sparkles';
  import { breakOutCandidates, dpiQuality, effectiveDpi, LOW_DPI } from '@core/assets';
  import {
    breakOutOfPanel,
    setElementLayer,
    updateElement,
    updateImageElements,
    updateImageFill,
  } from '@core/commands';
  import type { ImageElement, ImageMask, PageId, PanelId, ZLayer } from '@core/model';
  import { Button, IconButton, Panel, Select, Slider } from '../components';
  import FadeControls from '../fill/FadeControls.svelte';
  import { BLEND_OPTIONS } from '../lib/blendModes';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  let { pageId, images }: { pageId: PageId; images: ImageElement[] } = $props();

  const doc = getDocumentContext();
  const manager = getAssetManager();
  const editor = getEditorContext();

  const settings = $derived(doc.project.settings);
  const first = $derived(images[0]!);
  const single = $derived(images.length === 1 ? first : null);
  const ids = $derived(images.map((e) => e.id));
  const key = $derived(ids.join());
  const asset = $derived(single ? doc.project.assets[single.image.assetId] : undefined);
  const dpi = $derived(
    asset && single
      ? effectiveDpi(asset, {
          frame: { width: single.width, height: single.height },
          scale: single.image.scale,
        })
      : null,
  );
  const quality = $derived(dpi === null ? null : dpiQuality(dpi, settings));

  type Patch = Parameters<typeof updateImageElements.apply>[1]['patch'];
  function patch(p: Patch, merge?: string) {
    doc.run(updateImageElements, { pageId, ids, patch: p, merge: merge && `${merge}-${key}` });
  }
  function setOpacity(opacity: number) {
    doc.run(updateElement, { pageId, ids, patch: { opacity }, merge: `opacity-${key}` });
  }

  const allTop = $derived(
    images.every((e) => doc.project.pages[pageId]?.elements.some((x) => x.id === e.id)),
  );
  function setLayer(zLayer: ZLayer) {
    doc.run(setElementLayer, { pageId, ids, zLayer });
  }

  // Break-out
  const candidates = $derived(single ? breakOutCandidates(doc.project, pageId, single) : []);
  let chosen = $state<PanelId | null>(null);
  const panelId = $derived(candidates.find((c) => c.id === chosen)?.id ?? candidates[0]?.id ?? null);
  let side = $state<ImageMask['side']>('above');

  function breakOut() {
    if (!single || !panelId) return;
    doc.run(breakOutOfPanel, { pageId, elementId: single.id, panelId, side });
  }

  const mask = $derived(single?.mask ?? null);
  const linePct = $derived(mask ? mask.line * 100 : 0);
  function setMask(change: Partial<ImageMask>, merge?: string) {
    if (mask) patch({ mask: { ...mask, ...change } }, merge);
  }
</script>

<Panel title={images.length > 1 ? tr('{0} images', images.length) : tr('Image')}>
  <div class="stack">
    {#if single}
      <div class="asset">
        <div class="thumb">
          {#if asset && manager.thumbnailUrl(asset.hash)}
            <img src={manager.thumbnailUrl(asset.hash)} alt="" />
          {:else}
            <ImageIcon size={18} aria-hidden="true" />
          {/if}
        </div>
        <div class="info">
          <span class="name">{asset?.name ?? tr('Missing image')}</span>
          {#if asset}<span class="meta">{asset.width} × {asset.height} px</span>{/if}
        </div>
      </div>
      {#if dpi !== null}
        <p class="dpi {quality}" role="status">
          <strong>{tr('{0} DPI', Math.round(dpi))}</strong>
          {tr('at this size')}
          {#if quality === 'low'}{tr(
              '· too low for print (under {0})',
              LOW_DPI,
            )}{:else if quality === 'fair'}{tr("· below the project's {0}", settings.dpi)}{/if}
        </p>
      {/if}
    {/if}
    <Slider
      label={tr('Opacity')}
      min={0}
      max={1}
      step={0.01}
      precision={2}
      defaultValue={1}
      value={first.opacity}
      oninput={setOpacity}
      onchange={setOpacity}
    />
    <Select
      label={tr('Blend mode')}
      value={first.image.blendMode}
      options={BLEND_OPTIONS}
      onchange={(blendMode) => patch({ blendMode })}
    />
    {#if single}
      <FadeControls
        image={single.image}
        hideOpacity
        onchange={(change, merge) =>
          doc.run(updateImageFill, {
            pageId,
            target: { kind: 'image', id: single.id },
            patch: change,
            merge: merge && `${merge}-${key}`,
          })}
      />
    {/if}
    <div class="row">
      <span class="label">{tr('Flip')}</span>
      <IconButton
        icon={FlipHorizontal2}
        size="sm"
        label={tr('Flip horizontally')}
        active={first.image.flipX}
        onclick={() => patch({ flipX: !first.image.flipX })}
      />
      <IconButton
        icon={FlipVertical2}
        size="sm"
        label={tr('Flip vertically')}
        active={first.image.flipY}
        onclick={() => patch({ flipY: !first.image.flipY })}
      />
    </div>
    {#if single}
      <Button
        icon={Wand}
        size="sm"
        onclick={() => (editor.imageEdit = { pageId, target: { kind: 'image', id: single.id } })}
      >
        {tr('Edit image…')}
      </Button>
    {/if}
    {#if allTop}
      <Select
        label={tr('Layer')}
        value={first.zLayer}
        options={[
          { value: 'above', label: tr('Above panels') },
          { value: 'below', label: tr('Below panels') },
        ]}
        onchange={setLayer}
      />
    {/if}
  </div>
</Panel>

{#if single}
  <Panel title={tr('Panel break-out')}>
    <div class="stack">
      {#if mask}
        <p class="note">
          {tr('Only the panel area and what lies {0} the line stay visible.', mask.side)}
        </p>
        <Slider
          label={tr('Break-out line')}
          unit="%"
          min={Math.min(0, Math.floor(linePct))}
          max={Math.max(100, Math.ceil(linePct))}
          step={1}
          defaultValue={linePct}
          value={linePct}
          oninput={(v) => setMask({ line: v / 100 }, 'mask-line')}
          onchange={(v) => setMask({ line: v / 100 }, 'mask-line')}
        />
        <Select
          label={tr('Visible outside the panel')}
          value={mask.side}
          options={[
            { value: 'above', label: tr('Above the line') },
            { value: 'below', label: tr('Below the line') },
          ]}
          onchange={(s) => setMask({ side: s })}
        />
        <Button icon={Trash2} size="sm" variant="ghost" onclick={() => patch({ mask: null })}>
          {tr('Remove mask')}
        </Button>
      {:else if candidates.length}
        <p class="note">
          {tr(
            "Puts this image inside the panel and keeps a masked copy on top, so it spills over the panel's border.",
          )}
        </p>
        {#if candidates.length > 1}
          <Select
            label={tr('Panel')}
            value={panelId ?? candidates[0]!.id}
            options={candidates.map((c) => ({ value: c.id, label: `Panel ${c.number}` }))}
            onchange={(id) => (chosen = id)}
          />
        {/if}
        <Select
          label={tr('Spill over')}
          value={side}
          options={[
            { value: 'above', label: tr('The top edge') },
            { value: 'below', label: tr('The bottom edge') },
          ]}
          onchange={(s) => (side = s)}
        />
        <Button icon={Scissors} size="sm" onclick={breakOut}>{tr('Break out of panel')}</Button>
      {:else}
        <p class="note">{tr('Move the image over a panel to make it break out of it.')}</p>
      {/if}
    </div>
  </Panel>
{/if}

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
  .dpi,
  .note,
  .label {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .dpi,
  .note {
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
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .label {
    flex: 1;
  }
</style>
