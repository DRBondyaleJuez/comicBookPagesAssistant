<script lang="ts">
  import { computePanels } from '@core/layout';
  import { worldToScreen } from '@canvas/viewport';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  /** How long the outline of a change stays. */
  const SHOW_MS = 2600;

  const doc = getDocumentContext();
  const editor = getEditorContext();

  $effect(() => {
    const flash = editor.agentFlash;
    if (!flash) return;
    const timer = setTimeout(() => {
      if (editor.agentFlash === flash) editor.agentFlash = null;
    }, SHOW_MS);
    return () => clearTimeout(timer);
  });

  const change = $derived(editor.agentFlash?.changes.find((c) => c.pageId === editor.currentPageId));
  const page = $derived(change && doc.project.pages[change.pageId]);

  const boxes = $derived.by(() => {
    if (!change || !page) return [];
    const ids = new Set(change.elementIds);
    const view = editor.viewTransform;
    return page.elements
      .filter((e) => ids.has(e.id))
      .map((e) => {
        const at = worldToScreen(view, { x: e.x, y: e.y });
        return {
          id: e.id,
          ...at,
          width: e.width * view.zoom,
          height: e.height * view.zoom,
          rotation: e.rotation,
        };
      });
  });
  const panels = $derived.by(() => {
    if (!change?.panelIds.length || !page) return [];
    const ids = new Set(change.panelIds);
    return computePanels(page.layout, doc.project.settings)
      .filter((p) => ids.has(p.id))
      .map((p) => ({
        id: p.id,
        points: p.polygon
          .map((v) => worldToScreen(editor.viewTransform, v))
          .map((v) => `${v.x},${v.y}`)
          .join(' '),
      }));
  });
</script>

{#if boxes.length || panels.length}
  {#key editor.agentFlash?.key}
    <svg class="flash" aria-hidden="true" data-testid="agent-highlight">
      {#each panels as p (p.id)}<polygon points={p.points} />{/each}
      {#each boxes as b (b.id)}
        <rect
          x={b.x - 3}
          y={b.y - 3}
          width={b.width + 6}
          height={b.height + 6}
          rx="4"
          transform="rotate({b.rotation} {b.x + b.width / 2} {b.y + b.height / 2})"
        />
      {/each}
    </svg>
  {/key}
{/if}

<style>
  .flash {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    animation: fade 2.6s ease-out forwards;
  }
  polygon,
  rect {
    fill: var(--color-accent-soft);
    stroke: var(--color-accent);
    stroke-width: 2;
  }
  @keyframes fade {
    0%,
    55% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
</style>
