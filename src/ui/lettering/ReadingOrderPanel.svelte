<script lang="ts">
  import { tr } from '@ui/i18n';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import { setReadingOrder } from '@core/commands';
  import { pageReading, pageWords } from '@core/lettering';
  import { flattenElements, type ElementId, type PageId, type PanelId } from '@core/model';
  import { IconButton, Panel, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { elementLabel } from '../lib/layers';

  let { pageId }: { pageId: PageId } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const page = $derived(doc.project.pages[pageId]);
  const reading = $derived(page ? pageReading(page, doc.project.settings) : null);
  const words = $derived(page ? pageWords(page, doc.project.settings, doc.project.wordLimits) : null);
  const limits = $derived(doc.project.wordLimits);
  const elements = $derived(new Map(page ? flattenElements(page.elements).map((e) => [e.id, e]) : []));
  const panelNumber = $derived(new Map(reading?.panels.map((p) => [p.id, p.number]) ?? []));
  const manual = $derived(
    !!page && (page.readingOrder.panels.length > 0 || page.readingOrder.lettering.length > 0),
  );

  function moved<T>(list: readonly T[], from: number, to: number): T[] {
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
    return next;
  }
  function movePanel(from: number, to: number) {
    if (!reading || from === to) return;
    doc.run(setReadingOrder, {
      pageId,
      panels: moved(reading.panels.map((p) => p.id) as PanelId[], from, to),
    });
  }
  function moveLettering(from: number, to: number) {
    if (!reading || from === to) return;
    doc.run(setReadingOrder, { pageId, lettering: moved(reading.lettering as ElementId[], from, to) });
  }

  // Dragging a number onto another moves it there.
  let drag: { list: 'panels' | 'lettering'; index: number } | null = $state(null);
  function dropOn(list: 'panels' | 'lettering', index: number) {
    if (drag && drag.list === list) (list === 'panels' ? movePanel : moveLettering)(drag.index, index);
    drag = null;
  }
</script>

{#if page && reading && words}
  <Panel title={tr('Lettering')}>
    {#snippet actions()}
      {#if manual}
        <IconButton
          icon={RotateCcw}
          size="sm"
          label={tr('Back to automatic reading order')}
          onclick={() => doc.run(setReadingOrder, { pageId, panels: [], lettering: [] })}
        />
      {/if}
    {/snippet}
    <div class="stack">
      <p class="total" class:over={words.overPage}>
        {tr('{0} word{1} on this page', words.total, words.total === 1 ? '' : 's')}
        <span>{tr('(limit {0})', limits.page)}</span>
      </p>
      <Toggle
        label={tr('Show reading order on the canvas')}
        bind:checked={editor.overlays.readingOrder}
        onchange={() => editor.persistLayout()}
      />

      {#if reading.panels.length > 1}
        <h4>{tr('Panels')}</h4>
        <ol class="order" aria-label={tr('Panel reading order')}>
          {#each reading.panels as p, i (p.id)}
            <li
              draggable="true"
              class:dragging={drag?.list === 'panels' && drag.index === i}
              ondragstart={(e) => {
                drag = { list: 'panels', index: i };
                e.dataTransfer?.setData('text/plain', p.id);
              }}
              ondragover={(e) => e.preventDefault()}
              ondrop={(e) => {
                e.preventDefault();
                dropOn('panels', i);
              }}
              ondragend={() => (drag = null)}
            >
              <span class="num panel">{p.number}</span>
              <span class="label">{tr('Panel · {0} words', words.panels.get(p.id) ?? 0)}</span>
              <IconButton
                icon={ArrowUp}
                size="sm"
                label={tr('Read panel {0} earlier', p.number)}
                disabled={i === 0}
                onclick={() => movePanel(i, i - 1)}
              />
              <IconButton
                icon={ArrowDown}
                size="sm"
                label={tr('Read panel {0} later', p.number)}
                disabled={i === reading.panels.length - 1}
                onclick={() => movePanel(i, i + 1)}
              />
            </li>
          {/each}
        </ol>
      {/if}

      {#if reading.lettering.length}
        <h4>{tr('Balloons and text')}</h4>
        <ol class="order" aria-label={tr('Lettering reading order')}>
          {#each reading.lettering as id, i (id)}
            {@const e = elements.get(id)}
            {@const n = words.items.get(id) ?? 0}
            {#if e}
              <li
                draggable="true"
                class:dragging={drag?.list === 'lettering' && drag.index === i}
                ondragstart={(ev) => {
                  drag = { list: 'lettering', index: i };
                  ev.dataTransfer?.setData('text/plain', id);
                }}
                ondragover={(ev) => ev.preventDefault()}
                ondrop={(ev) => {
                  ev.preventDefault();
                  dropOn('lettering', i);
                }}
                ondragend={() => (drag = null)}
              >
                <span class="num">{i + 1}</span>
                <button type="button" class="label link" onclick={() => editor.selectElements([id])}>
                  {elementLabel(e)}
                </button>
                <span class="meta" class:over={n > limits.balloon}>
                  {reading.panelOf.has(id) ? `P${panelNumber.get(reading.panelOf.get(id)!)}` : '—'} · {n}w
                </span>
                <IconButton
                  icon={ArrowUp}
                  size="sm"
                  label={tr('Read {0} earlier', i + 1)}
                  disabled={i === 0}
                  onclick={() => moveLettering(i, i - 1)}
                />
                <IconButton
                  icon={ArrowDown}
                  size="sm"
                  label={tr('Read {0} later', i + 1)}
                  disabled={i === reading.lettering.length - 1}
                  onclick={() => moveLettering(i, i + 1)}
                />
              </li>
            {/if}
          {/each}
        </ol>
        <p class="note">{tr('Drag a number onto another to change the order.')}</p>
      {:else}
        <p class="note">{tr('No balloons or text on this page yet.')}</p>
      {/if}
    </div>
  </Panel>
{/if}

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .total {
    margin: 0;
    font-size: var(--text-sm);
  }
  .total span {
    color: var(--color-text-muted);
  }
  .over {
    color: var(--color-warning);
  }
  h4 {
    margin: var(--space-2) 0 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .order {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .order li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    cursor: grab;
  }
  .order li.dragging {
    opacity: 0.5;
  }
  .num {
    flex: none;
    display: inline-grid;
    place-items: center;
    min-width: 20px;
    height: 20px;
    padding: 0 var(--space-1);
    border: 1.5px solid var(--color-selection);
    border-radius: var(--radius-full);
    font-size: var(--text-xs);
    font-weight: var(--weight-bold);
    color: var(--color-selection);
  }
  .num.panel {
    background: var(--color-selection);
    color: var(--color-text-on-accent);
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
  }
  .link {
    border: none;
    background: none;
    padding: 0;
    text-align: left;
    color: var(--color-text);
    cursor: pointer;
  }
  .link:hover {
    text-decoration: underline;
  }
  .meta {
    flex: none;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .meta.over {
    color: var(--color-warning);
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
</style>
