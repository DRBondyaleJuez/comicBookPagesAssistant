<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { replaceMatch, replaceText } from '@core/commands';
  import { findInProject, FindError, type FindOptions, type TextMatch } from '@core/lettering';
  import { orderedPageIds } from '@core/model';
  import { Button, Modal, Toggle, toasts } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const uid = $props.id();

  let query = $state('');
  let replacement = $state('');
  let matchCase = $state(false);
  let wholeWord = $state(false);
  let regex = $state(false);

  const options = $derived<FindOptions>({ matchCase, wholeWord, regex });
  const result = $derived.by((): { matches: TextMatch[]; error: string | null } => {
    try {
      return { matches: findInProject(doc.project, query, options), error: null };
    } catch (err) {
      return { matches: [], error: err instanceof FindError ? err.message : 'Invalid search' };
    }
  });
  const pageNumber = $derived(new Map(orderedPageIds(doc.project).map((id, i) => [id, i + 1])));
  const KIND: Record<TextMatch['elementType'], string> = { balloon: 'Balloon', text: 'Text', sfx: 'SFX' };

  function jump(m: TextMatch) {
    editor.view = 'canvas';
    editor.openPage(m.pageId);
    editor.selectElements([m.elementId]);
  }

  function replaceOne(m: TextMatch) {
    doc.run(replaceMatch, { pageId: m.pageId, id: m.elementId, start: m.start, query, replacement, options });
  }

  function replaceAll() {
    const done = doc.run(replaceText, { query, replacement, options });
    if (done) toasts.show(done.replaced === 1 ? 'Replaced 1 match' : `Replaced ${done.replaced} matches`);
  }
</script>

<Modal bind:open title={tr('Find and replace')} width="620px">
  <div class="body">
    <div class="fields">
      <label class="field" for="{uid}-find">
        <span>{tr('Find')}</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input id="{uid}-find" bind:value={query} autocomplete="off" spellcheck="false" autofocus />
      </label>
      <label class="field" for="{uid}-replace">
        <span>{tr('Replace with')}</span>
        <input id="{uid}-replace" bind:value={replacement} autocomplete="off" />
      </label>
    </div>
    <div class="options">
      <Toggle label={tr('Match case')} bind:checked={matchCase} />
      <Toggle label={tr('Whole word')} bind:checked={wholeWord} />
      <Toggle label={tr('Regular expression')} bind:checked={regex} />
    </div>
    {#if result.error}
      <p class="error" role="alert">{tx(result.error)}</p>
    {:else if query}
      <p class="count" aria-live="polite">
        {result.matches.length === 1 ? tr('1 match') : tr('{0} matches', result.matches.length)}
        {#if regex}<span class="hint">{tr('· $1, $2 … insert captured text')}</span>{/if}
      </p>
    {/if}
    {#if result.matches.length}
      <ul class="results" aria-label={tr('Matches')}>
        {#each result.matches as m (`${m.elementId}:${m.start}`)}
          <li>
            <button type="button" class="match" onclick={() => jump(m)}>
              <span class="where">{tr('Page {0} · {1}', pageNumber.get(m.pageId), KIND[m.elementType])}</span>
              <span class="snippet">{m.before}<mark>{m.match}</mark>{m.after}</span>
            </button>
            <Button size="sm" variant="ghost" onclick={() => replaceOne(m)}>{tr('Replace')}</Button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>{tr('Close')}</Button>
    <Button variant="primary" disabled={!result.matches.length} onclick={replaceAll}>
      {tr('Replace all')}
    </Button>
  {/snippet}
</Modal>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .field input {
    height: 32px;
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg);
    font-size: var(--text-md);
    color: var(--color-text);
  }
  .field input:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-6);
  }
  .count,
  .error {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .error {
    color: var(--color-danger);
  }
  .hint {
    color: var(--color-text-subtle);
  }
  .results {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 320px;
    overflow: auto;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .results li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-right: var(--space-2);
    border-bottom: 1px solid var(--color-border);
  }
  .results li:last-child {
    border-bottom: none;
  }
  .match {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-4);
    border: none;
    background: none;
    color: var(--color-text);
    text-align: left;
    cursor: pointer;
  }
  .match:hover {
    background: var(--color-surface-2);
  }
  .where {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .snippet {
    font-size: var(--text-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  mark {
    background: var(--color-accent-soft);
    color: inherit;
    border-radius: var(--radius-sm);
  }
</style>
