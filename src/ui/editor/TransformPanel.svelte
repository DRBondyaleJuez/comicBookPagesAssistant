<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Link from '@lucide/svelte/icons/link';
  import Unlink from '@lucide/svelte/icons/unlink';
  import { moveElements, transformElements, updateImageElements } from '@core/commands';
  import { elementBounds, scaleSelection, unionRects } from '@core/geometry';
  import { fromMm, toMm, type Element } from '@core/model';
  import { IconButton, NumberField, Panel } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { keepsRatio } from './elementActions';

  let { elements }: { elements: Element[] } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const settings = $derived(doc.project.settings);
  const single = $derived(elements.length === 1 ? elements[0]! : null);
  const locked = $derived(elements.some((e) => e.locked));
  /** A single element shows its own (unrotated) box; several show their combined bounds. */
  const box = $derived(
    single
      ? { x: single.x, y: single.y, width: single.width, height: single.height }
      : (unionRects(elements.map(elementBounds)) ?? { x: 0, y: 0, width: 0, height: 0 }),
  );
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;
  const pageId = $derived(editor.currentPageId);
  const ids = $derived(elements.map((e) => e.id));
  const images = $derived(elements.length > 0 && elements.every((e) => e.type === 'image'));
  const lockRatio = $derived(keepsRatio(elements, editor.lockRatio));

  function setPosition(axis: 'x' | 'y', value: number) {
    if (!pageId) return;
    const delta = mm(value) - box[axis];
    if (Math.abs(delta) < 1e-6) return;
    doc.run(moveElements, { pageId, ids, dx: axis === 'x' ? delta : 0, dy: axis === 'y' ? delta : 0 });
  }

  function setSize(axis: 'width' | 'height', value: number) {
    if (!pageId) return;
    const next = Math.max(0.1, mm(value));
    const other = axis === 'width' ? 'height' : 'width';
    const ratio = box[axis] > 0 ? next / box[axis] : 1;
    const to = { ...box, [axis]: next, [other]: lockRatio ? box[other] * ratio : box[other] };
    if (single) doc.run(transformElements, { pageId, changes: [{ id: single.id, ...to }] });
    else doc.run(transformElements, { pageId, changes: scaleSelection(elements, to) });
  }

  function setRotation(value: number) {
    if (!pageId || !single) return;
    const rotation = ((((value + 180) % 360) + 360) % 360) - 180;
    doc.run(transformElements, { pageId, changes: [{ id: single.id, rotation }] });
  }

  function toggleRatio() {
    // Floating images remember their own lock.
    if (images) {
      if (pageId) doc.run(updateImageElements, { pageId, ids, patch: { lockAspect: !lockRatio } });
      return;
    }
    editor.lockRatio = !editor.lockRatio;
    editor.persistLayout();
  }
</script>

<Panel title={tr('Transform')}>
  <p class="summary">
    {#if single}{single.name || (single.type === 'sfx' ? tr('SFX') : tx(single.type))}{:else}{tr(
        '{0} elements',
        elements.length,
      )}{/if}
    {#if locked}<span class="locked">{tr('Locked')}</span>{/if}
  </p>
  <div class="grid">
    <NumberField
      label="X"
      {unit}
      {precision}
      value={show(box.x)}
      disabled={locked}
      onchange={(v) => setPosition('x', v)}
    />
    <NumberField
      label="Y"
      {unit}
      {precision}
      value={show(box.y)}
      disabled={locked}
      onchange={(v) => setPosition('y', v)}
    />
    <NumberField
      label="W"
      {unit}
      {precision}
      min={0}
      value={show(box.width)}
      disabled={locked}
      onchange={(v) => setSize('width', v)}
    />
    <NumberField
      label="H"
      {unit}
      {precision}
      min={0}
      value={show(box.height)}
      disabled={locked}
      onchange={(v) => setSize('height', v)}
    />
    <NumberField
      label={tr('Rotation')}
      unit="°"
      precision={1}
      value={single?.rotation ?? 0}
      disabled={locked || !single}
      onchange={setRotation}
    />
    <div class="ratio">
      <IconButton
        icon={lockRatio ? Link : Unlink}
        label={lockRatio ? tr('Unlock aspect ratio') : tr('Lock aspect ratio')}
        active={lockRatio}
        aria-pressed={lockRatio}
        onclick={toggleRatio}
      />
    </div>
  </div>
</Panel>

<style>
  .summary {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0 0 var(--space-4);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    text-transform: capitalize;
  }
  .locked {
    padding: 0 var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    font-size: var(--text-xs);
    text-transform: none;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
  .grid :global(.field) {
    width: 100%;
  }
  .grid :global(.box) {
    width: 100%;
  }
  .ratio {
    display: flex;
    align-items: flex-end;
  }
</style>
