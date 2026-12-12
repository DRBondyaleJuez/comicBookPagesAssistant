<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Layers2 from '@lucide/svelte/icons/layers-2';
  import SquareSquare from '@lucide/svelte/icons/square-square';
  import Scissors from '@lucide/svelte/icons/scissors';
  import type { LucideIcon } from '@lucide/svelte';
  import { setContainment } from '@core/commands';
  import { countWords } from '@core/lettering';
  import type { Containable } from '@core/balloons';
  import type { Containment } from '@core/model';
  import { IconButton, Panel } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  let { elements }: { elements: Containable[] } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const MODES: { value: Containment; label: string; icon: LucideIcon; hint: string }[] = [
    {
      value: 'float',
      label: 'Float above panels',
      icon: Layers2,
      hint: 'Sits above everything and stays put when the layout changes.',
    },
    {
      value: 'contain',
      label: 'Keep inside panel',
      icon: SquareSquare,
      hint: 'Stays inside the panel it is on and follows it when the layout changes.',
    },
    {
      value: 'clip',
      label: 'Clip by panel edge',
      icon: Scissors,
      hint: 'Cut by the edge of the panel it is on, and follows it when the layout changes.',
    },
  ];

  const pageId = $derived(editor.currentPageId);
  const page = $derived(pageId ? doc.project.pages[pageId] : undefined);
  const first = $derived(elements[0]!);
  const mixed = $derived(elements.some((e) => e.containment !== first.containment));
  const topLevel = $derived(!!page && elements.every((e) => page.elements.some((x) => x.id === e.id)));
  const panelName = $derived.by(() => {
    if (!page || elements.length !== 1 || first.containment === 'float') return null;
    const index = page.layout.panels.findIndex((p) => p.id === first.containerPanelId);
    return index >= 0 ? `In panel ${index + 1}` : 'Not over a panel';
  });
  const words = $derived(elements.reduce((n, e) => n + countWords(e.text), 0));
  const limit = $derived(doc.project.wordLimits.balloon);
  const overLimit = $derived(elements.some((e) => countWords(e.text) > limit));
  const hint = $derived(MODES.find((m) => m.value === first.containment)?.hint ?? '');

  function set(containment: Containment) {
    if (pageId) doc.run(setContainment, { pageId, ids: elements.map((e) => e.id), containment });
  }
</script>

<Panel title={tr('Placement')}>
  <div class="stack">
    <div class="buttons" role="group" aria-label={tr('Placement')}>
      {#each MODES as m (m.value)}
        <IconButton
          icon={m.icon}
          size="sm"
          label={m.label}
          active={!mixed && first.containment === m.value}
          disabled={m.value !== 'float' && !topLevel}
          onclick={() => set(m.value)}
        />
      {/each}
      {#if panelName}<span class="where">{tx(panelName)}</span>{/if}
    </div>
    <p class="note">
      {topLevel ? (mixed ? tr('Mixed placements.') : hint) : tr('Grouped balloons and text float.')}
    </p>
    <p class="note words" class:over={overLimit}>
      {tr(
        '{0} word{1}{2}',
        words,
        words === 1 ? '' : 's',
        overLimit ? ` ${tr('· over the limit of {0} per balloon', limit)}` : '',
      )}
    </p>
  </div>
</Panel>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .buttons {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .where {
    margin-left: auto;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .words.over {
    color: var(--color-warning);
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
</style>
