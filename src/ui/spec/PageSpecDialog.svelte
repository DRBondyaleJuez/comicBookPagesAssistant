<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { computePanels } from '@core/layout';
  import { compilePageSpec, decompilePage, type ParsedPageSpec } from '@core/spec';
  import { pageNumber, type Element } from '@core/model';
  import { getUiApi } from '../api/appApi';
  import { Button, Modal, toasts } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { parseSpecText } from './parse';

  let { open = $bindable(false) }: { open: boolean } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const uid = $props.id();

  const EXAMPLE = `{
  "rows": [
    { "height": 2, "panels": [
      { "description": "The city at dusk",
        "balloons": [{ "kind": "caption", "text": "Meanwhile…" }] }
    ] },
    { "panels": [
      { "width": 2, "balloons": [
        { "speaker": "Maya", "text": "Did you hear that?" }
      ] },
      { "balloons": [{ "kind": "sfx", "text": "KRAK" }] }
    ] }
  ],
  "bleedPanels": [1]
}`;

  let text = $state('');
  let failure = $state<string | null>(null);
  let busy = $state(false);

  const page = $derived(editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined);
  const number = $derived(page ? pageNumber(doc.project, page.id) : 0);
  const trim = $derived(doc.project.settings);

  interface Preview {
    error: null;
    spec: ParsedPageSpec;
    panels: { id: string; points: string; x: number; y: number; notes: string; art: boolean }[];
    lettering: Element[];
  }

  const result = $derived.by((): Preview | { error: string } | null => {
    if (!open || !page || !text.trim()) return null;
    const { spec, error } = parseSpecText(text);
    if (!spec) return { error: error ?? '' };
    try {
      const compiled = compilePageSpec(spec, doc.project, page);
      const shapes = new Map(computePanels(compiled.layout, trim).map((s) => [s.id, s.polygon]));
      const added = new Set(compiled.created);
      return {
        error: null,
        spec,
        panels: compiled.panelIds.map((id) => {
          const polygon = shapes.get(id) ?? [];
          const panel = compiled.layout.panels.find((p) => p.id === id)!;
          return {
            id,
            points: polygon.map((p) => `${p.x},${p.y}`).join(' '),
            x: polygon.reduce((s, p) => s + p.x, 0) / (polygon.length || 1),
            y: polygon.reduce((s, p) => s + p.y, 0) / (polygon.length || 1),
            notes: panel.notes,
            art: panel.fill.type === 'image',
          };
        }),
        lettering: compiled.elements.filter((e) => added.has(e.id)),
      };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });
  const ready = $derived(result && 'panels' in result ? result : null);

  function useThisPage() {
    if (!page) return;
    text = JSON.stringify(decompilePage(page, doc.project), null, 2);
    failure = null;
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toasts.show('Copied');
    } catch {
      toasts.show('The browser did not allow copying', { kind: 'error' });
    }
  }

  async function apply() {
    if (!ready || !page) return;
    busy = true;
    failure = null;
    try {
      await getUiApi().applyPageSpec({ pageId: page.id, spec: ready.spec });
      open = false;
      text = '';
      editor.view = 'canvas';
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title={tr('Page spec')} width="820px">
  <div class="body">
    <div class="left">
      <label class="field" for="{uid}-spec">
        <span>{tr('Spec (JSON)')}</span>
        <textarea id="{uid}-spec" rows="20" bind:value={text} placeholder={EXAMPLE} spellcheck="false"
        ></textarea>
      </label>
      <div class="row">
        <Button size="sm" onclick={useThisPage}>{tr('Write this page as a spec')}</Button>
        <Button size="sm" variant="ghost" disabled={!text.trim()} onclick={() => void copy()}>
          {tr('Copy')}
        </Button>
      </div>
    </div>
    <div class="right">
      <h3>{tr('Page {0} becomes', number)}</h3>
      <div class="sheet">
        <svg
          viewBox="0 0 {trim.width} {trim.height}"
          role="img"
          aria-label={ready ? tr('Preview: {0} panels', ready.panels.length) : tr('No preview yet')}
        >
          <rect class="paper" width={trim.width} height={trim.height} />
          {#each ready?.panels ?? [] as p, i (p.id)}
            <polygon class:art={p.art} points={p.points}><title>{p.notes}</title></polygon>
            <text x={p.x} y={p.y} font-size={trim.height / 22}>{i + 1}</text>
          {/each}
          {#each ready?.lettering ?? [] as e (e.id)}
            <rect
              class="lettering"
              x={e.x}
              y={e.y}
              width={e.width}
              height={e.height}
              rx={Math.min(e.width, e.height) / 3}
            >
              <title>{'text' in e ? e.text : ''}</title>
            </rect>
          {/each}
        </svg>
      </div>
      {#if failure || result?.error}
        <p class="error" role="alert">{tx(failure ?? result?.error ?? '')}</p>
      {:else}
        <p class="note">
          {tr(
            'A spec gives rows of panels, a template or dividers, and what each panel holds. Anything it leaves out of a panel stays. docs/agent/README.md explains the format.',
          )}
        </p>
      {/if}
    </div>
  </div>

  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>{tr('Cancel')}</Button>
    <Button variant="primary" disabled={!ready || busy} onclick={() => void apply()}>
      {tr('Apply to page {0}', number)}
    </Button>
  {/snippet}
</Modal>

<style>
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
    gap: var(--space-6);
  }
  .left,
  .right {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  textarea {
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    white-space: pre;
    resize: vertical;
  }
  textarea:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .row {
    display: flex;
    gap: var(--space-3);
  }
  h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  .sheet {
    display: grid;
    place-items: center;
    padding: var(--space-5);
    border-radius: var(--radius-md);
    background: var(--color-backdrop);
  }
  svg {
    max-width: 100%;
    height: 300px;
  }
  .paper {
    fill: var(--color-paper);
  }
  polygon {
    fill: none;
    stroke: var(--color-ink);
    stroke-width: 0.8;
  }
  polygon.art {
    fill: var(--color-accent-soft);
  }
  text {
    fill: var(--color-ink);
    opacity: 0.45;
    text-anchor: middle;
    dominant-baseline: central;
  }
  .lettering {
    fill: var(--color-paper);
    stroke: var(--color-accent);
    stroke-width: 0.8;
  }
  .note,
  .error {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.5;
  }
  .note {
    color: var(--color-text-muted);
  }
  .error {
    color: var(--color-danger);
    overflow-wrap: anywhere;
  }
</style>
