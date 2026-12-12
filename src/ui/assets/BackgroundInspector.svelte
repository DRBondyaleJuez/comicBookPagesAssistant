<script lang="ts">
  import { tr } from '@ui/i18n';
  import type { Page } from '@core/model';
  import { Panel } from '../components';
  import FillPicker from '../fill/FillPicker.svelte';
  import ImageFillInspector from './ImageFillInspector.svelte';

  let { page }: { page: Page } = $props();
</script>

<Panel title={tr('Background')}>
  <div class="stack">
    <FillPicker
      pageId={page.id}
      targets={[{ kind: 'background' }]}
      fill={page.background}
      colorLabel={tr('Paper color')}
    />
    {#if page.background.type !== 'image'}
      <p class="hint">{tr('Drop an image on the page outside the panels to use it as the background.')}</p>
    {/if}
  </div>
</Panel>
{#if page.background.type === 'image'}
  <ImageFillInspector pageId={page.id} target={{ kind: 'background' }} image={page.background.image} />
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
