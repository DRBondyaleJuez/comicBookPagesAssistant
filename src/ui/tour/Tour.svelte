<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { Button, Kbd } from '../components';
  import { keymap } from '../stores/keymap.svelte';
  import { TOUR_STEPS, tour } from './tourState.svelte';

  const step = $derived(tour.step === null ? null : TOUR_STEPS[tour.step]!);
  const last = $derived(tour.step === TOUR_STEPS.length - 1);

  let rect = $state<DOMRect | null>(null);
  let viewport = $state({ width: window.innerWidth, height: window.innerHeight });
  let card: HTMLElement | undefined = $state();
  let cardSize = $state({ width: 340, height: 200 });

  // Follow the highlighted element while it moves (panels resize, layout settles).
  $effect(() => {
    const target = step?.target;
    if (!target) {
      rect = null;
      return;
    }
    let frame = 0;
    const measure = () => {
      const el = document.querySelector(target);
      const r = el?.getBoundingClientRect() ?? null;
      if (
        !r ||
        !rect ||
        r.x !== rect.x ||
        r.y !== rect.y ||
        r.width !== rect.width ||
        r.height !== rect.height
      )
        rect = r;
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  });

  $effect(() => {
    if (!card) return;
    const ro = new ResizeObserver(() => {
      if (card) cardSize = { width: card.offsetWidth, height: card.offsetHeight };
    });
    ro.observe(card);
    return () => ro.disconnect();
  });

  // Focus the main button so Enter moves on and screen readers read the step.
  let nextButton: HTMLElement | undefined = $state();
  $effect(() => {
    void tour.step;
    nextButton?.querySelector('button')?.focus();
  });

  const PAD = 6;
  const GAP = 14;
  const position = $derived.by(() => {
    const { width: vw, height: vh } = viewport;
    const { width: cw, height: ch } = cardSize;
    if (!rect) return { left: (vw - cw) / 2, top: (vh - ch) / 2 };
    const clampX = (x: number) => Math.max(GAP, Math.min(vw - cw - GAP, x));
    const clampY = (y: number) => Math.max(GAP, Math.min(vh - ch - GAP, y));
    // Beside the target where it fits (right, left, below, above), else over its middle.
    if (rect.right + GAP + cw < vw) return { left: rect.right + GAP, top: clampY(rect.top + 24) };
    if (rect.left - GAP - cw > 0) return { left: rect.left - GAP - cw, top: clampY(rect.top + 24) };
    if (rect.bottom + GAP + ch < vh)
      return { left: clampX(rect.left + rect.width / 2 - cw / 2), top: rect.bottom + GAP };
    if (rect.top - GAP - ch > 0)
      return { left: clampX(rect.left + rect.width / 2 - cw / 2), top: rect.top - GAP - ch };
    return {
      left: clampX(rect.left + rect.width / 2 - cw / 2),
      top: clampY(rect.top + rect.height / 2 - ch / 2),
    };
  });

  // The editor ignores keys while the tour is open (see EditorShell); these move through it.
  function onkeydowncapture(e: KeyboardEvent) {
    if (!tour.active) return;
    if (e.key === 'Escape') tour.finish();
    else if (e.key === 'ArrowRight') tour.next();
    else if (e.key === 'ArrowLeft') tour.back();
    else return;
    e.preventDefault();
  }
</script>

<svelte:window
  {onkeydowncapture}
  onresize={() => (viewport = { width: window.innerWidth, height: window.innerHeight })}
/>

{#if step && tour.step !== null}
  <div class="tour" data-testid="tour">
    {#if rect}
      <div
        class="spotlight"
        style:left="{rect.left - PAD}px"
        style:top="{rect.top - PAD}px"
        style:width="{rect.width + PAD * 2}px"
        style:height="{rect.height + PAD * 2}px"
      ></div>
    {:else}
      <div class="dim"></div>
    {/if}
    <div
      class="card"
      bind:this={card}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      aria-describedby="tour-body"
      style:left="{position.left}px"
      style:top="{position.top}px"
    >
      <p class="count">{tr('{0} of {1}', tour.step + 1, TOUR_STEPS.length)}</p>
      <h2 id="tour-title">{tx(step.title)}</h2>
      <p id="tour-body">{step.body}</p>
      {#if step.shortcuts?.length}
        <p class="keys">
          {#each step.shortcuts as id (id)}
            {@const key = keymap.label(id)}
            {#if key}<Kbd>{key}</Kbd>{/if}
          {/each}
        </p>
      {/if}
      <div class="buttons">
        {#if !last}
          <Button variant="ghost" size="sm" onclick={() => tour.finish()}>{tr('Skip tour')}</Button>
        {/if}
        <span class="spacer"></span>
        {#if tour.step > 0}
          <Button variant="secondary" size="sm" onclick={() => tour.back()}>{tr('Back')}</Button>
        {/if}
        <span bind:this={nextButton}>
          <Button variant="primary" size="sm" onclick={() => tour.next()}>
            {last ? tr('Start editing') : tr('Next')}
          </Button>
        </span>
      </div>
    </div>
  </div>
{/if}

<style>
  .tour {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
  }
  .dim {
    position: absolute;
    inset: 0;
    background: var(--color-overlay);
  }
  .spotlight {
    position: absolute;
    border-radius: var(--radius-lg);
    box-shadow:
      0 0 0 2px var(--color-accent),
      0 0 0 100vmax var(--color-overlay);
    transition:
      left 0.2s ease,
      top 0.2s ease,
      width 0.2s ease,
      height 0.2s ease;
    pointer-events: none;
  }
  .card {
    position: absolute;
    width: min(340px, calc(100vw - 32px));
    padding: var(--space-7);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface);
    color: var(--color-text);
    box-shadow: var(--shadow-lg);
  }
  .count {
    margin: 0 0 var(--space-2);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  h2 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-lg);
  }
  p {
    margin: 0;
    line-height: 1.5;
  }
  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-top: var(--space-5);
  }
  .buttons {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    margin-top: var(--space-7);
  }
  .spacer {
    flex: 1;
  }
  @media (prefers-reduced-motion: reduce) {
    .spotlight {
      transition: none;
    }
  }
</style>
