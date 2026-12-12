<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
  import Plus from '@lucide/svelte/icons/plus';
  import Replace from '@lucide/svelte/icons/replace';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import X from '@lucide/svelte/icons/x';
  import { addGradient, removeGradient } from '@core/commands';
  import {
    GRADIENT_PRESETS,
    MAX_STOPS,
    MIN_STOPS,
    cssStops,
    gradientCss,
    insertStop,
    moveStop,
    removeStop,
    reverseStops,
    sameGradient,
    sampleGradient,
    swapEndColors,
  } from '@core/fill';
  import { newId, type Gradient, type GradientStop } from '@core/model';
  import { Button, ColorPicker, IconButton, NumberField, Select, Slider } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import AngleDial from './AngleDial.svelte';
  import StopBar from './StopBar.svelte';

  interface Props {
    gradient: Gradient;
    /** Whether the center and radius can be dragged on the page. */
    handles?: boolean;
    onchange: (gradient: Gradient, merge?: string) => void;
  }
  let { gradient, handles = false, onchange }: Props = $props();

  const doc = getDocumentContext();

  let picked = $state(0);
  const selected = $derived(Math.min(picked, gradient.stops.length - 1));
  const stop = $derived(gradient.stops[selected]!);

  const set = (change: Partial<Gradient>, merge?: string) => onchange({ ...gradient, ...change }, merge);
  const setStops = (stops: GradientStop[], merge?: string) => set({ stops }, merge);

  function setColor(color: string) {
    setStops(
      gradient.stops.map((s, i) => (i === selected ? { ...s, color } : s)),
      `stop-color-${selected}`,
    );
  }

  /** Adds a stop halfway to the next one (or the previous, from the last stop). */
  function addStop() {
    const other = gradient.stops[selected + 1] ?? gradient.stops[selected - 1]!;
    const offset = (stop.offset + other.offset) / 2;
    const next = insertStop(gradient.stops, { offset, color: sampleGradient(gradient.stops, offset) });
    if (!next) return;
    picked = next.index;
    setStops(next.stops);
  }
  function deleteStop() {
    const next = removeStop(gradient.stops, selected);
    if (!next) return;
    picked = Math.min(selected, next.length - 1);
    setStops(next);
  }

  // ---------- presets ----------

  const copy = (g: Gradient): Gradient => JSON.parse(JSON.stringify(g)) as Gradient;
  const saved = $derived(doc.project.gradients);
  function applyPreset(g: Gradient) {
    picked = 0;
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

  <div>
    <StopBar
      stops={gradient.stops}
      bind:selected={() => selected, (i) => (picked = i)}
      background="linear-gradient(to right, {cssStops(gradient.stops)})"
      label={tr('Color stops')}
      colorOf={(s) => s.color}
      describe={(s) => s.color}
      sample={(offset) => ({ offset, color: sampleGradient(gradient.stops, offset) })}
      onchange={setStops}
    />
    <div class="tools">
      <IconButton
        icon={Plus}
        size="sm"
        label={tr('Add stop')}
        disabled={gradient.stops.length >= MAX_STOPS}
        onclick={addStop}
      />
      <IconButton
        icon={Trash2}
        size="sm"
        label={tr('Remove stop')}
        disabled={gradient.stops.length <= MIN_STOPS}
        onclick={deleteStop}
      />
      <span class="spacer"></span>
      <IconButton
        icon={ArrowLeftRight}
        size="sm"
        label={tr('Reverse gradient')}
        onclick={() => {
          picked = gradient.stops.length - 1 - selected;
          setStops(reverseStops(gradient.stops));
        }}
      />
      <IconButton
        icon={Replace}
        size="sm"
        label={tr('Swap end colors')}
        onclick={() => setStops(swapEndColors(gradient.stops))}
      />
    </div>
  </div>

  <ColorPicker alpha label={tr('Stop {0} color', selected + 1)} value={stop.color} onchange={setColor} />
  <NumberField
    label={tr('Stop position')}
    unit="%"
    min={0}
    max={100}
    step={5}
    precision={0}
    value={Math.round(stop.offset * 100)}
    onchange={(v) => {
      const next = moveStop(gradient.stops, selected, v / 100);
      picked = next.index;
      setStops(next.stops);
    }}
  />

  {#if gradient.kind === 'linear'}
    <AngleDial value={gradient.angle} onchange={(angle, merge) => set({ angle }, merge)} />
  {:else}
    <div class="grid">
      <NumberField
        label={tr('Center X')}
        unit="%"
        min={-100}
        max={200}
        step={5}
        precision={0}
        width="100%"
        value={Math.round(gradient.center.x * 100)}
        onchange={(x) => set({ center: { ...gradient.center, x: x / 100 } })}
      />
      <NumberField
        label={tr('Center Y')}
        unit="%"
        min={-100}
        max={200}
        step={5}
        precision={0}
        width="100%"
        value={Math.round(gradient.center.y * 100)}
        onchange={(y) => set({ center: { ...gradient.center, y: y / 100 } })}
      />
    </div>
    <Slider
      label={tr('Gradient radius')}
      unit="%"
      min={1}
      max={200}
      step={1}
      defaultValue={100}
      value={Math.round(gradient.radius * 100)}
      oninput={(v) => set({ radius: v / 100 }, 'gradient-radius')}
      onchange={(v) => set({ radius: v / 100 }, 'gradient-radius')}
    />
    {#if handles}
      <p class="hint">{tr('Drag the center and the circle’s dot on the page to place the gradient.')}</p>
    {/if}
  {/if}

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
  .tools {
    display: flex;
    gap: var(--space-2);
  }
  .spacer {
    flex: 1;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.45;
    color: var(--color-text-muted);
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
