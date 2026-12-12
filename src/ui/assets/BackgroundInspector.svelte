<script lang="ts">
  import { tr } from '@ui/i18n';
  import { setPageBackground } from '@core/commands';
  import type { Page } from '@core/model';
  import { ColorPicker, Panel } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import ImageFillInspector from './ImageFillInspector.svelte';

  let { page }: { page: Page } = $props();

  const doc = getDocumentContext();
  const color = $derived(page.background.type === 'color' ? page.background.color : '#ffffff');
</script>

{#if page.background.type === 'image'}
  <ImageFillInspector pageId={page.id} target={{ kind: 'background' }} image={page.background.image} />
{:else}
  <Panel title={tr('Background')}>
    <div class="stack">
      <ColorPicker
        label={tr('Paper color')}
        value={color}
        onchange={(c) =>
          doc.run(setPageBackground, {
            pageId: page.id,
            background: { type: 'color', color: c },
            merge: `bg-${page.id}`,
          })}
      />
      <p class="hint">{tr('Drop an image on the page outside the panels to use it as the background.')}</p>
    </div>
  </Panel>
{/if}

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--color-text-muted);
  }
</style>
