<script lang="ts">
  import { localizeDecimals, tr } from '@ui/i18n';
  import {
    formatLength,
    liveArea,
    type BalloonElement,
    type FxElement,
    type ShapeElement,
    type SfxElement,
    type TextElement,
  } from '@core/model';
  import { Panel, Tabs, Toggle } from '../components';
  import PageStoryPanel from '../story/PageStoryPanel.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext, type InspectorTab } from '../stores/editor.svelte';
  import { getElementActionsContext } from './elementActions';
  import TransformPanel from './TransformPanel.svelte';
  import ArrangePanel from './ArrangePanel.svelte';
  import PanelInspector from './PanelInspector.svelte';
  import DividerInspector from './DividerInspector.svelte';
  import LayoutInspector from './LayoutInspector.svelte';
  import ShapeInspector from './ShapeInspector.svelte';
  import ImageFillInspector from '../assets/ImageFillInspector.svelte';
  import BackgroundInspector from '../assets/BackgroundInspector.svelte';
  import FloatingImageInspector from '../assets/FloatingImageInspector.svelte';
  import LayersPanel from '../layers/LayersPanel.svelte';
  import HistoryPanel from '../history/HistoryPanel.svelte';
  import VersionsPanel from '../history/VersionsPanel.svelte';
  import TextInspector from '../text/TextInspector.svelte';
  import BalloonInspector from '../text/BalloonInspector.svelte';
  import PlacementPanel from '../text/PlacementPanel.svelte';
  import SfxInspector from '../text/SfxInspector.svelte';
  import FxInspector from '../fx/FxInspector.svelte';
  import ReadingOrderPanel from '../lettering/ReadingOrderPanel.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const actions = getElementActionsContext();

  const tabs: { id: InspectorTab; label: string }[] = [
    { id: 'design', label: 'Design' },
    { id: 'page', label: 'Page' },
    { id: 'layers', label: 'Layers' },
    { id: 'history', label: 'History' },
  ];

  const settings = $derived(doc.project.settings);
  const pageId = $derived(editor.currentPageId);
  const live = $derived(liveArea(settings));
  const fmt = (mm: number) => localizeDecimals(formatLength(mm, settings.unit, settings.dpi));
  const selectedElements = $derived.by(() => {
    void editor.selectedElementIds;
    void doc.project;
    return actions.selectedElements;
  });

  const selectedShapes = $derived(selectedElements.filter((e) => e.type === 'shape'));
  const selectedImages = $derived(selectedElements.filter((e) => e.type === 'image'));
  const selectedTexts = $derived(
    selectedElements.filter(
      (e): e is TextElement | BalloonElement => e.type === 'text' || e.type === 'balloon',
    ),
  );
  const selectedBalloons = $derived(
    selectedElements.filter((e): e is BalloonElement => e.type === 'balloon'),
  );
  const selectedSfx = $derived(selectedElements.filter((e): e is SfxElement => e.type === 'sfx'));
  const selectedFx = $derived(selectedElements.filter((e): e is FxElement => e.type === 'fx'));
  /** A pen path selected together with one SFX, to set the letters on. */
  const sfxPath = $derived.by(() => {
    if (selectedSfx.length !== 1 || selectedElements.length !== 2) return null;
    const other = selectedElements.find((e) => e.type !== 'sfx');
    return other?.type === 'shape' && other.shape === 'path' ? (other as ShapeElement) : null;
  });
  const page = $derived(pageId ? doc.project.pages[pageId] : undefined);
  const selectedPanels = $derived(
    page ? page.layout.panels.filter((p) => editor.selectedPanelIds.includes(p.id)) : [],
  );
  const selectedEdges = $derived(
    page ? page.layout.edges.filter((e) => editor.selectedEdgeIds.includes(e.id)) : [],
  );

  // Selecting something on an empty selection shows its properties.
  let hadSelection = false;
  $effect(() => {
    const has = selectedElements.length > 0 || selectedPanels.length > 0 || selectedEdges.length > 0;
    if (has && !hadSelection && editor.inspectorTab === 'page') editor.inspectorTab = 'design';
    hadSelection = has;
  });
</script>

<aside class="inspector" aria-label={tr('Inspector')}>
  <div class="tabs"><Tabs {tabs} bind:value={editor.inspectorTab} label={tr('Inspector sections')} /></div>

  <div class="scroll">
    {#if editor.inspectorTab === 'page' && pageId}
      {#key pageId}<PageStoryPanel {pageId} /><ReadingOrderPanel {pageId} />{/key}
    {:else if editor.inspectorTab === 'design'}
      {#if selectedElements.length}
        <TransformPanel elements={selectedElements} />
        <ArrangePanel elements={selectedElements} />
      {/if}
      {#if selectedSfx.length && (selectedSfx.length === selectedElements.length || sfxPath)}
        <SfxInspector elements={selectedSfx} pathShape={sfxPath} />
      {/if}
      {#if selectedFx.length && selectedFx.length === selectedElements.length}
        <FxInspector elements={selectedFx} />
      {/if}
      {#if selectedShapes.length && selectedShapes.length === selectedElements.length}
        <ShapeInspector shapes={selectedShapes} />
        {#if selectedShapes.length === 1 && selectedShapes[0]!.fill.type === 'image' && pageId}
          <ImageFillInspector
            {pageId}
            target={{ kind: 'shape', id: selectedShapes[0]!.id }}
            image={selectedShapes[0]!.fill.image}
          />
        {/if}
      {/if}
      {#if selectedBalloons.length && selectedBalloons.length === selectedElements.length}
        <BalloonInspector balloons={selectedBalloons} />
      {/if}
      {#if selectedTexts.length && selectedTexts.length === selectedElements.length}
        <PlacementPanel elements={selectedTexts} />
        <TextInspector elements={selectedTexts} />
      {/if}
      {#if selectedImages.length && selectedImages.length === selectedElements.length && pageId}
        <FloatingImageInspector {pageId} images={selectedImages} />
      {/if}
      {#if selectedPanels.length === 1 && selectedPanels[0]!.fill.type === 'image' && pageId}
        <ImageFillInspector
          {pageId}
          target={{ kind: 'panel', id: selectedPanels[0]!.id }}
          image={selectedPanels[0]!.fill.image}
        />
      {/if}
      {#if selectedPanels.length}
        <PanelInspector panels={selectedPanels} />
      {/if}
      {#if selectedEdges.length && page}
        <DividerInspector edges={selectedEdges} pageGutter={page.layout.gutter} />
      {/if}
      {#if page && pageId && !selectedElements.length}
        <LayoutInspector {pageId} layout={page.layout} />
      {/if}
      {#if page && !selectedElements.length && !selectedPanels.length && !selectedEdges.length}
        <BackgroundInspector {page} />
      {/if}
      <Panel title={tr('Page format')}>
        <dl class="facts">
          <dt>{tr('Trim size')}</dt>
          <dd>{fmt(settings.width)} × {fmt(settings.height)}</dd>
          <dt>{tr('Bleed')}</dt>
          <dd>{fmt(settings.bleed)}</dd>
          <dt>{tr('Padding (top / bottom)')}</dt>
          <dd>{fmt(settings.padding.top)} / {fmt(settings.padding.bottom)}</dd>
          <dt>{tr('Padding (left / right)')}</dt>
          <dd>{fmt(settings.padding.left)} / {fmt(settings.padding.right)}</dd>
          <dt>{tr('Live area')}</dt>
          <dd>{fmt(live.width)} × {fmt(live.height)}</dd>
          <dt>{tr('Gutter')}</dt>
          <dd>{fmt(settings.defaultGutter)}</dd>
          <dt>{tr('Resolution')}</dt>
          <dd>{tr('{0} DPI', settings.dpi)}</dd>
          <dt>{tr('Reading direction')}</dt>
          <dd>{settings.readingDirection === 'ltr' ? tr('Left to right') : tr('Right to left')}</dd>
        </dl>
      </Panel>
      <Panel title={tr('Overlays')}>
        <Toggle
          label={tr('Bleed area')}
          bind:checked={editor.overlays.bleed}
          onchange={() => editor.persistLayout()}
        />
        <Toggle
          label={tr('Live area (padding)')}
          bind:checked={editor.overlays.liveArea}
          onchange={() => editor.persistLayout()}
        />
        <Toggle
          label={tr('10 mm grid')}
          bind:checked={editor.overlays.grid}
          onchange={() => editor.persistLayout()}
        />
      </Panel>
    {:else if editor.inspectorTab === 'layers'}
      <LayersPanel />
    {:else if editor.inspectorTab === 'history'}
      <HistoryPanel />
      <VersionsPanel />
    {/if}
  </div>
</aside>

<style>
  .inspector {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--color-surface);
  }
  .tabs {
    padding: var(--space-4) var(--space-5);
    border-bottom: 1px solid var(--color-border);
  }
  .scroll {
    /* Contains absolutely positioned bits (visually hidden labels) so they never stretch the page. */
    position: relative;
    flex: 1;
    overflow: auto;
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-3) var(--space-5);
    margin: 0;
    font-size: var(--text-sm);
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
