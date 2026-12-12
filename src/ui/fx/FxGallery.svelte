<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import X from '@lucide/svelte/icons/x';
  import { FX_GROUP_LABELS, FX_PRESETS, type FxPreset, type FxPresetGroup } from '@core/fx';
  import { drawFxPreview } from '@canvas/fx';
  import { IconButton } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { applyFxPreset, fxTarget } from './applyFx';

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const GROUPS: FxPresetGroup[] = ['focus', 'speed', 'tone', 'texture', 'shadow'];

  function preview(canvas: HTMLCanvasElement, preset: FxPreset) {
    drawFxPreview(canvas, preset);
  }

  const hint = (group: FxPresetGroup) => {
    void editor.selectedPanelIds;
    void editor.selectedElementIds;
    void doc.project;
    return fxTarget(group, doc, editor);
  };
</script>

<aside class="drawer" aria-label={tr('Comic effects')}>
  <header>
    <h2>{tr('Comic effects')}</h2>
    <IconButton icon={X} label={tr('Close effects')} size="sm" onclick={() => (editor.fxOpen = false)} />
  </header>
  <div class="scroll">
    {#each GROUPS as group (group)}
      <section aria-label={tx(FX_GROUP_LABELS[group])}>
        <h3>{tx(FX_GROUP_LABELS[group])}</h3>
        <p class="hint">{hint(group)}</p>
        <ul class="grid">
          {#each FX_PRESETS.filter((p) => p.group === group) as preset (preset.id)}
            <li>
              <button
                type="button"
                class="pick"
                aria-label="{tx(FX_GROUP_LABELS[group])}: {tx(preset.name)}"
                onclick={() => applyFxPreset(preset, doc, editor)}
              >
                <canvas width="120" height="90" use:preview={preset} aria-hidden="true"></canvas>
                <span class="name">{tx(preset.name)}</span>
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
</aside>

<style>
  .drawer {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: min(340px, 100%);
    padding: var(--space-5);
    background: var(--color-surface);
    border-right: 1px solid var(--color-border);
    box-shadow: var(--shadow-lg);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: var(--text-md);
    font-weight: 600;
  }
  .scroll {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    overflow-y: auto;
  }
  h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .hint {
    margin: var(--space-1) 0 var(--space-3);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .pick {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    cursor: pointer;
    text-align: left;
  }
  .pick:hover,
  .pick:focus-visible {
    border-color: var(--color-accent);
    outline: none;
  }
  canvas {
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: var(--radius-sm);
  }
  .name {
    font-size: var(--text-sm);
    line-height: 1.2;
  }
</style>
