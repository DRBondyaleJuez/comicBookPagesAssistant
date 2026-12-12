<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Pipette from '@lucide/svelte/icons/pipette';
  import { colorAlpha, opaqueColor, withAlpha } from '@core/fill';
  import IconButton from './IconButton.svelte';
  import Slider from './Slider.svelte';

  interface Props {
    value: string;
    label: string;
    swatches?: string[];
    onchange?: (value: string) => void;
    /** Replaces the screen eyedropper with your own picking (such as from an image). */
    onpick?: () => void;
    /** Whether that picking is armed (shows the pipette pressed). */
    picking?: boolean;
    pickLabel?: string;
    /** Offers an opacity slider; the value is then #rrggbbaa when translucent. */
    alpha?: boolean;
  }

  const DEFAULT_SWATCHES = [
    '#17161c',
    '#ffffff',
    '#fbf8f2',
    '#8a8392',
    '#e2471f',
    '#f2c14e',
    '#5fd39a',
    '#2a6fd4',
    '#8b5cf6',
    '#ff7eb6',
  ];

  let {
    value = $bindable(),
    label: labelText,
    swatches = DEFAULT_SWATCHES,
    onchange,
    onpick,
    picking = false,
    pickLabel = 'Pick color from the image',
    alpha = false,
  }: Props = $props();
  const label = $derived(tx(labelText));

  const id = $props.id();
  const solid = $derived(opaqueColor(value));
  const opacity = $derived(colorAlpha(value));
  /** Picks a color, keeping the opacity when there is one to keep. */
  const setColor = (v: string) => set(alpha ? withAlpha(v, opacity) : v);
  let hexDraft = $state<string | null>(null);

  interface EyeDropperResult {
    sRGBHex: string;
  }
  interface EyeDropperCtor {
    new (): { open(): Promise<EyeDropperResult> };
  }
  const EyeDropperApi = (globalThis as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

  function set(v: string) {
    const norm = v.toLowerCase();
    if (norm !== value) {
      value = norm;
      onchange?.(norm);
    }
  }

  function commitHex() {
    if (hexDraft !== null) {
      const t = hexDraft.trim().replace(/^#?/, '#');
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)) setColor(opaqueColor(t));
      else if (alpha && /^#[0-9a-f]{8}$/i.test(t)) set(t);
    }
    hexDraft = null;
  }

  async function pick() {
    if (!EyeDropperApi) return;
    try {
      const result = await new EyeDropperApi().open();
      setColor(result.sRGBHex);
    } catch {
      // User cancelled.
    }
  }
</script>

<fieldset class="picker">
  <legend>{label}</legend>
  <div class="row">
    <label class="native" style:--color={value}>
      <span class="visually-hidden">{tr('{0}: custom color', label)}</span>
      <input type="color" value={solid} oninput={(e) => setColor(e.currentTarget.value)} />
    </label>
    <label for={id} class="visually-hidden">{tr('{0} hex value', label)}</label>
    <input
      {id}
      class="hex"
      type="text"
      spellcheck="false"
      value={hexDraft ?? value}
      oninput={(e) => (hexDraft = e.currentTarget.value)}
      onblur={commitHex}
      onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
    {#if onpick}
      <IconButton icon={Pipette} label={pickLabel} size="sm" active={picking} onclick={onpick} />
    {:else if EyeDropperApi}
      <IconButton icon={Pipette} label={tr('Pick color from screen')} size="sm" onclick={pick} />
    {/if}
  </div>
  <div class="swatches" role="group" aria-label={tr('{0} swatches', label)}>
    {#each swatches as s (s)}
      <button
        type="button"
        class="swatch"
        class:selected={s.toLowerCase() === solid}
        style:background={s}
        aria-label={s}
        aria-pressed={s.toLowerCase() === solid}
        onclick={() => setColor(s)}
      ></button>
    {/each}
  </div>
  {#if alpha}
    <Slider
      label={tr('Color opacity')}
      unit="%"
      min={0}
      max={100}
      step={1}
      defaultValue={100}
      value={Math.round(opacity * 100)}
      oninput={(v) => set(withAlpha(value, v / 100))}
      onchange={(v) => set(withAlpha(value, v / 100))}
    />
  {/if}
</fieldset>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .native {
    position: relative;
    width: var(--control-h-md);
    height: var(--control-h-md);
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border-strong);
    background:
      linear-gradient(var(--color), var(--color)),
      repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 / 10px 10px;
    cursor: pointer;
    flex: none;
    overflow: hidden;
  }
  .native input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .hex {
    width: 84px;
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    text-transform: lowercase;
  }
  .hex:focus-visible {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
  }
  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .swatch {
    width: 18px;
    height: 18px;
    padding: 0;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border-strong);
    cursor: pointer;
    transition: transform var(--duration-fast);
  }
  .swatch:hover {
    transform: scale(1.12);
  }
  .swatch.selected {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
</style>
