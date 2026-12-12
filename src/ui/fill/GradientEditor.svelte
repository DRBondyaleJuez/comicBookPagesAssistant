<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
  import Replace from '@lucide/svelte/icons/replace';
  import X from '@lucide/svelte/icons/x';
  import { addGradient, removeGradient } from '@core/commands';
  import {
    GRADIENT_PRESETS,
    cssStops,
    gradientCss,
    sameGradient,
    sampleGradient,
    swapEndColors,
  } from '@core/fill';
  import { newId, type Gradient } from '@core/model';
  import { Button, ColorPicker, IconButton, Select } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import GradientPlacement from './GradientPlacement.svelte';
  import StopEditor from './StopEditor.svelte';

  interface Props {
    gradient: Gradient;
    /** Whether the center and radius can be dragged on the page. */
    handles?: boolean;
    onchange: (gradient: Gradient, merge?: string) => void;
  }
  let { gradient, handles = false, onchange }: Props = $props();

  const doc = getDocumentContext();

  const set = (change: Partial<Gradient>, merge?: string) => onchange({ ...gradient, ...change }, merge);

  // ---------- presets ----------

  const copy = (g: Gradient): Gradient => JSON.parse(JSON.stringify(g)) as Gradient;
  const saved = $derived(doc.project.gradients);
  function applyPreset(g: Gradient) {
    onchange(copy(g));
  }

  let naming = $state(false);
  let name = $state('');
  function save(e: SubmitEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { kind, stops, angle, center, radius } = copy(gradient);
    const result = doc.run(addGradient, {
      gradient: {
        id: newId('gradient'),
        name: name.trim(),
        gradient: { kind, stops, angle, center, radius },
      },
    });
    if (result === undefined) return;
    naming = false;
    name = '';
  }
</script>

<div class="stack">
  <Select
    label={tr('Gradient type')}
    value={gradient.kind}
    options={[
      { value: 'linear', label: tr('Linear') },
      { value: 'radial', label: tr('Radial') },
    ]}
    onchange={(kind) => set({ kind })}
  />

  <StopEditor
    stops={gradient.stops}
    background="linear-gradient(to right, {cssStops(gradient.stops)})"
    label={tr('Color stops')}
    colorOf={(s) => s.color}
    describe={(s) => s.color}
    sample={(offset) => ({ offset, color: sampleGradient(gradient.stops, offset) })}
    onchange={(stops, merge) => set({ stops }, merge)}
  >
    {#snippet tools()}
      <IconButton
        icon={Replace}
        size="sm"
        label={tr('Swap end colors')}
        onclick={() => set({ stops: swapEndColors(gradient.stops) })}
      />
    {/snippet}
    {#snippet value(stop, index, setStop)}
      <ColorPicker
        alpha
        label={tr('Stop {0} color', index + 1)}
        value={stop.color}
        onchange={(color) => setStop({ ...stop, color })}
      />
    {/snippet}
  </StopEditor>

  <GradientPlacement {gradient} {handles} onchange={set} />

  <div class="presets" role="group" aria-label={tr('Gradient presets')}>
    {#each GRADIENT_PRESETS as p (p.id)}
      <button
        type="button"
        class="preset"
        class:selected={sameGradient(p.gradient, gradient)}
        style:--fill={gradientCss(p.gradient)}
        aria-label={tx(p.name)}
        title={tx(p.name)}
        onclick={() => applyPreset(p.gradient)}
      ></button>
    {/each}
  </div>
  {#if saved.length}
    <div class="presets" role="group" aria-label={tr('Saved gradients')}>
      {#each saved as g (g.id)}
        <span class="saved">
          <button
            type="button"
            class="preset"
            class:selected={sameGradient(g.gradient, gradient)}
            style:--fill={gradientCss(g.gradient)}
            aria-label={g.name}
            title={g.name}
            onclick={() => applyPreset(g.gradient)}
          ></button>
          <button
            type="button"
            class="delete"
            aria-label={tr('Delete gradient "{0}"', g.name)}
            title={tr('Delete gradient "{0}"', g.name)}
            onclick={() => doc.run(removeGradient, { id: g.id })}
          >
            <X size={10} aria-hidden="true" />
          </button>
        </span>
      {/each}
    </div>
  {/if}
  {#if naming}
    <form onsubmit={save}>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        autofocus
        class="name"
        aria-label={tr('Gradient name')}
        placeholder={tr('Gradient name')}
        maxlength={80}
        bind:value={name}
        onkeydown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          naming = false;
        }}
      />
      <Button type="submit" size="sm" disabled={!name.trim()}>{tr('Save')}</Button>
    </form>
  {:else}
    <Button icon={BookmarkPlus} size="sm" onclick={() => (naming = true)}>{tr('Save gradient…')}</Button>
  {/if}
</div>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .presets {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: var(--space-3);
  }
  .preset {
    display: block;
    width: 100%;
    height: 28px;
    padding: 0;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    background:
      var(--fill),
      repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 / 10px 10px;
    cursor: pointer;
  }
  .preset:hover {
    border-color: var(--color-text-muted);
  }
  .preset.selected {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
  .preset:focus-visible,
  .delete:focus-visible {
    outline: var(--focus-width) solid var(--color-focus);
    outline-offset: 2px;
  }
  .saved {
    position: relative;
  }
  .delete {
    position: absolute;
    top: -6px;
    right: -6px;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 1px solid var(--color-border-strong);
    border-radius: 50%;
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
    opacity: 0;
  }
  .saved:hover .delete,
  .saved:focus-within .delete {
    opacity: 1;
  }
  form {
    display: flex;
    gap: var(--space-3);
  }
  .name {
    flex: 1;
    min-width: 0;
    height: var(--control-h-sm);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
</style>
