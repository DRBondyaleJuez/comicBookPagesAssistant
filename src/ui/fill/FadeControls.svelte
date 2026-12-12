<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import {
    FADE_PRESETS,
    createFade,
    cssStops,
    fadeGradient,
    gradientCss,
    sameFade,
    sampleFade,
  } from '@core/fill';
  import type { ImageFade, ImageFill } from '@core/model';
  import { Select, Slider, Toggle } from '../components';
  import GradientPlacement from './GradientPlacement.svelte';
  import StopEditor from './StopEditor.svelte';

  interface Props {
    image: ImageFill;
    /** Whether a radial fade can be placed on the page. */
    handles?: boolean;
    /** Leave the flat opacity out (floating images have it with their other settings). */
    hideOpacity?: boolean;
    /** A changed opacity or fade (null removes the fade); `merge` groups drags. */
    onchange: (change: { opacity?: number; fade?: ImageFade | null }, merge?: string) => void;
  }
  let { image, handles = false, hideOpacity = false, onchange }: Props = $props();

  const fade = $derived(image.fade);
  const set = (change: Partial<ImageFade>, merge?: string) => {
    if (fade) onchange({ fade: { ...fade, ...change } }, merge && `fade-${merge}`);
  };
  const copy = (f: ImageFade): ImageFade => JSON.parse(JSON.stringify(f)) as ImageFade;
  const percent = (alpha: number) => `${Math.round(alpha * 100)} %`;
</script>

<div class="stack" role="group" aria-label={tr('Transparency')}>
  {#if !hideOpacity}
    <Slider
      label={tr('Image opacity')}
      min={0}
      max={1}
      step={0.01}
      precision={2}
      defaultValue={1}
      value={image.opacity}
      oninput={(opacity) => onchange({ opacity }, 'opacity')}
      onchange={(opacity) => onchange({ opacity }, 'opacity')}
    />
  {/if}
  <Toggle
    label={tr('Transparency gradient')}
    checked={!!fade}
    onchange={(on) => onchange({ fade: on ? createFade() : null })}
  />
  {#if fade}
    <div class="presets" role="group" aria-label={tr('Fade presets')}>
      {#each FADE_PRESETS as p (p.id)}
        <button
          type="button"
          class="preset"
          class:selected={sameFade(p.fade, fade)}
          style:--mask={gradientCss(fadeGradient(p.fade))}
          aria-label={tx(p.name)}
          title={tx(p.name)}
          onclick={() => onchange({ fade: copy(p.fade) })}
        ></button>
      {/each}
    </div>
    <Select
      label={tr('Gradient type')}
      value={fade.kind}
      options={[
        { value: 'linear', label: tr('Linear') },
        { value: 'radial', label: tr('Radial') },
      ]}
      onchange={(kind) => set({ kind })}
    />
    <StopEditor
      stops={fade.stops}
      background="linear-gradient(to right, {cssStops(fadeGradient(fade).stops)})"
      label={tr('Opacity stops')}
      colorOf={(s) => `rgb(0 0 0 / ${s.alpha})`}
      describe={(s) => percent(s.alpha)}
      sample={(offset) => ({ offset, alpha: Math.round(sampleFade(fade.stops, offset) * 1000) / 1000 })}
      onchange={(stops, merge) => set({ stops }, merge)}
    >
      {#snippet value(stop, index, setStop)}
        <Slider
          label={tr('Stop {0} opacity', index + 1)}
          unit="%"
          min={0}
          max={100}
          step={1}
          value={Math.round(stop.alpha * 100)}
          oninput={(v) => setStop({ ...stop, alpha: v / 100 })}
          onchange={(v) => setStop({ ...stop, alpha: v / 100 })}
        />
      {/snippet}
    </StopEditor>
    <GradientPlacement gradient={fade} {handles} onchange={set} />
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
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-3);
  }
  .preset {
    position: relative;
    height: 36px;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    background: repeating-conic-gradient(var(--color-checker-a) 0 25%, var(--color-checker-b) 0 50%) 0 0 /
      10px 10px;
    cursor: pointer;
  }
  .preset::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--color-info);
    mask-image: var(--mask);
  }
  .preset:hover {
    border-color: var(--color-text-muted);
  }
  .preset.selected {
    outline: 2px solid var(--color-accent);
    outline-offset: 1px;
  }
  .preset:focus-visible {
    outline: var(--focus-width) solid var(--color-focus);
    outline-offset: 2px;
  }
</style>
