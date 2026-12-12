<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { importScript } from '@core/commands';
  import { parseScript, planScript, type PlannedPage } from '@core/lettering';
  import { orderedPageIds, type ChapterId, type PageId } from '@core/model';
  import { Button, Modal, Select, toasts } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const uid = $props.id();

  const EXAMPLE = `PAGE 1
PANEL 1: A rooftop at night.
CAPTION: Meanwhile, downtown…
MAYA (WHISPER): Did you hear that?
LEO: Hear what?
PANEL 2
SFX: KRAK
LEO (SHOUT): Look out!`;

  let script = $state('');
  let chapterId = $state<string>('');
  let startPageId = $state<string>('');

  // Start where the user is: the current page's chapter and the current page.
  $effect(() => {
    if (!open) return;
    const current = editor.currentPageId;
    const chapter = doc.project.chapters.find((c) => current && c.pageIds.includes(current));
    chapterId = (chapter ?? doc.project.chapters[0])?.id ?? '';
    startPageId = chapter && current ? current : '';
  });

  const chapter = $derived(doc.project.chapters.find((c) => c.id === chapterId));
  const pageNumber = $derived(new Map(orderedPageIds(doc.project).map((id, i) => [id, i + 1])));
  const chapterOptions = $derived(
    doc.project.chapters.map((c) => ({ value: c.id, label: c.title || tr('Untitled'), raw: true })),
  );
  const pageOptions = $derived(
    (chapter?.pageIds ?? []).map((id) => {
      const p = doc.project.pages[id];
      return {
        value: id,
        label: `${tr('Page {0}', pageNumber.get(id))}${p?.title ? ` · ${p.title}` : ''}`,
        raw: true,
      };
    }),
  );
  const start = $derived(
    chapter?.pageIds.includes(startPageId as PageId) ? (startPageId as PageId) : chapter?.pageIds[0],
  );

  const parsed = $derived(parseScript(script));
  const plan = $derived(
    chapter
      ? planScript(doc.project, parsed, { chapterId: chapter.id as ChapterId, startPageId: start })
      : null,
  );
  const canImport = $derived(!!plan && parsed.pages.some((p) => p.panels.length > 0));

  function describe(p: PlannedPage): string {
    const parts: string[] = [];
    if (p.balloons) parts.push(tr('{0} balloon{1}', p.balloons, p.balloons === 1 ? '' : 's'));
    if (p.captions) parts.push(tr('{0} caption{1}', p.captions, p.captions === 1 ? '' : 's'));
    if (p.sfx) parts.push(tr('{0} SFX', p.sfx));
    return parts.join(', ') || tr('no lettering');
  }

  function run() {
    if (!chapter) return;
    const result = doc.run(importScript, { chapterId: chapter.id, startPageId: start, script });
    if (!result) return;
    toasts.show(
      `Imported ${result.pageIds.length} page${result.pageIds.length === 1 ? '' : 's'} (${result.elements} items)`,
    );
    if (result.pageIds[0]) {
      editor.view = 'canvas';
      editor.openPage(result.pageIds[0]);
    }
    open = false;
    script = '';
  }
</script>

<Modal bind:open title={tr('Import script')} width="820px">
  <div class="body">
    <div class="left">
      <label class="field" for="{uid}-script">
        <span>{tr('Script')}</span>
        <textarea id="{uid}-script" rows="16" bind:value={script} placeholder={EXAMPLE} spellcheck="true"
        ></textarea>
      </label>
      <p class="note">
        {tr('Start pages with')} <code>PAGE 1</code>
        {tr('and panels with')} <code>PANEL 1</code>{tr('. Lines are')}
        <code>NAME: words</code>, <code>NAME (WHISPER): …</code>
        {tr('(also THOUGHT, SHOUT, RADIO),')}
        <code>CAPTION: …</code>
        {tr('and')} <code>SFX: …</code>.
      </p>
    </div>
    <div class="right">
      <div class="target">
        <Select
          label={tr('Chapter')}
          value={chapterId}
          options={chapterOptions}
          onchange={(v) => (chapterId = v)}
        />
        <Select
          label={tr('Script page 1 goes on')}
          value={start ?? ''}
          options={pageOptions}
          onchange={(v) => (startPageId = v)}
        />
      </div>
      <h3>{tr('Preview')}</h3>
      {#if plan && plan.pages.length}
        <ul class="plan" aria-label={tr('Import preview')}>
          {#each plan.pages as p, i (i)}
            <li>
              <strong>
                {tr(
                  'Script page {0} → {1}',
                  p.number,
                  p.pageId ? tr('page {0}', pageNumber.get(p.pageId)) : tr('new page'),
                )}
              </strong>
              <span>{tr('{0} in {1} panel{2}', describe(p), p.needed, p.needed === 1 ? '' : 's')}</span>
              {#if p.template}
                <span class={p.replacesContent ? 'warn' : ''}>
                  {tr(
                    'Layout becomes "{0}" ({1} panels){2}',
                    tx(p.template.name),
                    p.template.panels,
                    p.replacesContent ? tr(', replacing its dividers') : '',
                  )}
                </span>
              {/if}
              {#if p.existingLettering}
                <span>{tr('Keeps the {0} balloons and text already there', p.existingLettering)}</span>
              {/if}
            </li>
          {/each}
        </ul>
        {#if plan.newPages}
          <p class="note">
            {tr('Adds {0} page{1} at the end of the chapter.', plan.newPages, plan.newPages === 1 ? '' : 's')}
          </p>
        {/if}
      {:else}
        <p class="note">{tr('Paste or type a script to see what it will add.')}</p>
      {/if}
      {#if plan?.warnings.length}
        <ul class="warnings" aria-label={tr('Script warnings')}>
          {#each plan.warnings as w, i (i)}
            <li>{w.line ? `${tr('Line {0}:', w.line)} ` : ''}{tx(w.message)}</li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>

  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>{tr('Cancel')}</Button>
    <Button variant="primary" disabled={!canImport} onclick={run}>{tr('Import')}</Button>
  {/snippet}
</Modal>

<style>
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    gap: var(--space-6);
  }
  .left,
  .right {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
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
    resize: vertical;
  }
  textarea:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .target {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h3 {
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  .plan,
  .warnings {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    max-height: 260px;
    overflow: auto;
  }
  .plan li {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
  }
  .plan span {
    color: var(--color-text-muted);
    font-size: var(--text-xs);
  }
  .plan .warn,
  .warnings li {
    color: var(--color-warning);
  }
  .warnings li {
    font-size: var(--text-xs);
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  code {
    font-size: var(--text-xs);
  }
</style>
