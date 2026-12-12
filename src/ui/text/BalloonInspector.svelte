<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import {
    linkBalloons,
    setBalloonDefault,
    setBalloonTails,
    updateBalloons,
    type BalloonPatch,
  } from '@core/commands';
  import { BALLOON_KINDS, balloonKindLabel, balloonStyleOf, defaultTailTip } from '@core/balloons';
  import {
    balloonHasTails,
    fromMm,
    toMm,
    type BalloonElement,
    type BalloonKind,
    type Shadow,
    type Tail,
  } from '@core/model';
  import {
    Button,
    ColorPicker,
    IconButton,
    NumberField,
    Panel,
    Select,
    Slider,
    Toggle,
    toasts,
  } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { elementLabel } from '../lib/layers';

  let { balloons }: { balloons: BalloonElement[] } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();

  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;
  const first = $derived(balloons[0]!);
  const ids = $derived(balloons.map((b) => b.id));
  const key = $derived(ids.join());
  const pageId = $derived(editor.currentPageId);
  const single = $derived(balloons.length === 1);

  function patch(p: BalloonPatch, merge?: string) {
    if (pageId) doc.run(updateBalloons, { pageId, ids, patch: p, merge: merge && `${merge}-${key}` });
  }

  const KIND_OPTIONS = BALLOON_KINDS.map((k) => ({ value: k.kind, label: k.label }));

  /** What the look's points are called for each kind, if it has any. */
  const LOOK: Partial<Record<BalloonKind, { points: string; depth: string }>> = {
    thought: { points: 'Bumps', depth: 'Bumpiness' },
    shout: { points: 'Spikes', depth: 'Spike depth' },
    electronic: { points: 'Teeth', depth: 'Tooth depth' },
  };
  const look = $derived(LOOK[first.kind]);

  const fillColor = $derived(first.fill.type === 'color' ? first.fill.color : '#ffffff');

  const DEFAULT_SHADOW: Shadow = { color: '#000000', opacity: 0.35, blur: 1.5, offsetX: 1, offsetY: 1 };
  const shadow = $derived(first.shadow);

  // ---------- tails ----------

  function setTails(tails: Tail[], merge?: string) {
    if (pageId && single)
      doc.run(setBalloonTails, { pageId, id: first.id, tails, merge: merge && `${merge}-${key}` });
  }
  function patchTail(index: number, change: Partial<Tail>, merge?: string) {
    setTails(
      first.tails.map((t, i) => (i === index ? { ...t, ...change } : t)),
      merge,
    );
  }
  function addTail() {
    const base = first.tails.at(-1);
    setTails([
      ...first.tails,
      {
        tip: defaultTailTip(first, first.tails.length + 1),
        baseWidth: base?.baseWidth ?? (first.kind === 'thought' ? 4 : 6),
        bend: -(base?.bend ?? 0.25),
      },
    ]);
  }

  // ---------- link ----------

  const others = $derived.by(() => {
    const page = pageId ? doc.project.pages[pageId] : undefined;
    if (!page || !single) return [];
    return page.elements.filter((e): e is BalloonElement => e.type === 'balloon' && e.id !== first.id);
  });
  const linkOptions = $derived([
    { value: '', label: 'None' },
    ...others.map((b) => ({ value: b.id, label: elementLabel(b) })),
  ]);
  function setLink(to: string) {
    if (!pageId) return;
    const target = others.find((b) => b.id === to);
    doc.run(linkBalloons, { pageId, id: first.id, to: target ? target.id : null });
  }

  // ---------- defaults ----------

  const hasDefault = $derived(!!doc.project.balloonStyles[first.kind]);
  function saveDefault() {
    const result = doc.run(setBalloonDefault, { kind: first.kind, style: balloonStyleOf(first) });
    if (result !== undefined)
      toasts.show(`New ${balloonKindLabel(first.kind).toLowerCase()} balloons will look like this`);
  }
</script>

<Panel title={single ? 'Balloon' : `${balloons.length} balloons`}>
  <div class="stack">
    <Select label="Kind" value={first.kind} options={KIND_OPTIONS} onchange={(kind) => patch({ kind })} />
    <ColorPicker
      label="Fill"
      value={fillColor}
      onchange={(color) => patch({ fill: { type: 'color', color } }, 'fill')}
    />
    <ColorPicker
      label="Outline"
      value={first.stroke.color}
      onchange={(color) => patch({ stroke: { color } }, 'stroke')}
    />
    <div class="grid">
      <NumberField
        label="Outline width"
        {unit}
        {precision}
        min={0}
        step={0.1}
        value={show(first.stroke.width)}
        onchange={(v) => patch({ stroke: { width: Math.max(0, mm(v)) } })}
      />
      <NumberField
        label="Padding"
        {unit}
        {precision}
        min={0}
        step={0.5}
        value={show(first.padding)}
        onchange={(v) => patch({ padding: Math.max(0, mm(v)) })}
      />
    </div>
    <Toggle
      label="Fit balloon to text"
      checked={first.autoSize}
      onchange={(autoSize) => patch({ autoSize })}
    />
    {#if first.autoSize}
      <Slider
        label="Shape (wide ↔ tall)"
        min={0.25}
        max={6}
        step={0.05}
        precision={2}
        defaultValue={1.6}
        value={first.aspect}
        oninput={(aspect) => patch({ aspect }, 'aspect')}
        onchange={(aspect) => patch({ aspect }, 'aspect')}
      />
    {:else}
      <p class="note">The text shrinks to fit. Resizing a balloon by hand turns fitting off.</p>
    {/if}
    {#if look}
      <NumberField
        label={look.points}
        min={3}
        max={64}
        step={1}
        precision={0}
        value={first.look.points}
        onchange={(points) => patch({ look: { points: Math.round(Math.min(64, Math.max(3, points))) } })}
      />
      <Slider
        label={look.depth}
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={first.look.depth}
        oninput={(depth) => patch({ look: { depth } }, 'depth')}
        onchange={(depth) => patch({ look: { depth } }, 'depth')}
      />
      <Slider
        label="Irregularity"
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={first.look.jitter}
        oninput={(jitter) => patch({ look: { jitter } }, 'jitter')}
        onchange={(jitter) => patch({ look: { jitter } }, 'jitter')}
      />
    {/if}
    <Toggle
      label="Drop shadow"
      checked={shadow !== null}
      onchange={(on) => patch({ shadow: on ? { ...DEFAULT_SHADOW } : null })}
    />
    {#if shadow}
      <ColorPicker
        label="Shadow color"
        value={shadow.color}
        onchange={(color) => patch({ shadow: { color } }, 'shadow-color')}
      />
      <Slider
        label="Shadow opacity"
        min={0}
        max={1}
        step={0.01}
        precision={2}
        value={shadow.opacity}
        oninput={(opacity) => patch({ shadow: { opacity } }, 'shadow-opacity')}
        onchange={(opacity) => patch({ shadow: { opacity } }, 'shadow-opacity')}
      />
      <div class="grid three">
        <NumberField
          label="Blur"
          {unit}
          {precision}
          min={0}
          value={show(shadow.blur)}
          onchange={(v) => patch({ shadow: { blur: Math.max(0, mm(v)) } })}
        />
        <NumberField
          label="Offset X"
          {unit}
          {precision}
          value={show(shadow.offsetX)}
          onchange={(v) => patch({ shadow: { offsetX: mm(v) } })}
        />
        <NumberField
          label="Offset Y"
          {unit}
          {precision}
          value={show(shadow.offsetY)}
          onchange={(v) => patch({ shadow: { offsetY: mm(v) } })}
        />
      </div>
    {/if}
    {#if single}
      <div class="row">
        <Button size="sm" icon={BookmarkPlus} onclick={saveDefault}>
          Use for new {balloonKindLabel(first.kind).toLowerCase()} balloons
        </Button>
        {#if hasDefault}
          <IconButton
            icon={RotateCcw}
            label="Forget the saved look for this kind"
            onclick={() => doc.run(setBalloonDefault, { kind: first.kind, style: null })}
          />
        {/if}
      </div>
    {/if}
  </div>
</Panel>

{#if single && balloonHasTails(first.kind)}
  <Panel title={first.kind === 'thought' ? 'Thought trails' : 'Tails'}>
    <div class="stack">
      {#each first.tails as tail, i (i)}
        <div class="tail">
          <div class="tail-head">
            <span>{first.kind === 'thought' ? 'Trail' : 'Tail'} {i + 1}</span>
            <IconButton
              icon={Trash2}
              label={`Remove ${first.kind === 'thought' ? 'trail' : 'tail'} ${i + 1}`}
              onclick={() => setTails(first.tails.filter((_, j) => j !== i))}
            />
          </div>
          <NumberField
            label={first.kind === 'thought' ? 'Bubble size' : 'Base width'}
            {unit}
            {precision}
            min={0}
            step={0.5}
            value={show(tail.baseWidth)}
            onchange={(v) => patchTail(i, { baseWidth: Math.max(0, mm(v)) })}
          />
          <Slider
            label="Bend"
            min={-1}
            max={1}
            step={0.01}
            precision={2}
            defaultValue={0}
            value={tail.bend}
            oninput={(bend) => patchTail(i, { bend }, `bend-${i}`)}
            onchange={(bend) => patchTail(i, { bend }, `bend-${i}`)}
          />
        </div>
      {/each}
      {#if first.tails.length < 8}
        <Button size="sm" icon={Plus} onclick={addTail}>
          Add {first.kind === 'thought' ? 'trail' : 'tail'}
        </Button>
      {/if}
      <p class="note">Drag a tail's dot on the canvas to point it at the speaker, and its ring to bend it.</p>
    </div>
  </Panel>
{/if}

{#if single && others.length}
  <Panel title="Linked balloon">
    <div class="stack">
      <Select label="Continues into" value={first.link?.to ?? ''} options={linkOptions} onchange={setLink} />
      {#if first.link}
        <NumberField
          label="Bridge width"
          {unit}
          {precision}
          min={0.5}
          step={0.5}
          value={show(first.link.width)}
          onchange={(v) =>
            pageId &&
            first.link &&
            doc.run(linkBalloons, { pageId, id: first.id, to: first.link.to, width: Math.max(0.5, mm(v)) })}
        />
      {/if}
    </div>
  </Panel>
{/if}

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
    align-items: end;
  }
  .grid.three {
    grid-template-columns: 1fr 1fr 1fr;
  }
  .grid :global(.field),
  .grid :global(.box) {
    width: 100%;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .tail {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-bottom: var(--space-3);
    border-bottom: 1px solid var(--color-border);
  }
  .tail-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--color-text-muted);
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
</style>
