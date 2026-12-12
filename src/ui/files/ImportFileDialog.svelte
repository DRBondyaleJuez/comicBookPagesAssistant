<script lang="ts">
  import { localizeDecimals, tr } from '@ui/i18n';
  import { importProjectFile } from '@core/commands';
  import { geometryChanged } from '@core/layout';
  import {
    formatLength,
    orderedPageIds,
    type ChapterId,
    type PageId,
    type ProjectSettings,
  } from '@core/model';
  import { storeCbpmFiles } from '@services/files';
  import { AssetService, getDatabase } from '@services/storage';
  import { Button, Modal, Select, Tabs, Toggle, toasts } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const uid = $props.id();

  let open = $state(false);
  const file = $derived(editor.importFile);
  const source = $derived(file?.project);

  let chapterIds = $state<ChapterId[]>([]);
  let into = $state<'newChapters' | 'chapter'>('newChapters');
  let chapterId = $state('');
  let position = $state('end');
  let busy = $state(false);

  // A newly opened file: everything chosen, new chapters at the end.
  let shownFor: unknown = null;
  $effect(() => {
    if (!file) {
      open = false;
      shownFor = null;
      return;
    }
    if (shownFor === file) return;
    shownFor = file;
    chapterIds = file.project.chapters.filter((c) => c.pageIds.length).map((c) => c.id as ChapterId);
    into = 'newChapters';
    const current = editor.currentPageId;
    const chapter = doc.project.chapters.find((c) => current && c.pageIds.includes(current));
    chapterId = (chapter ?? doc.project.chapters[0])?.id ?? '';
    position = chapter && current ? `after:${current}` : 'end';
    open = true;
  });

  const pageTotal = $derived(
    source
      ? source.chapters
          .filter((c) => chapterIds.includes(c.id as ChapterId))
          .reduce((n, c) => n + c.pageIds.length, 0)
      : 0,
  );
  const resized = $derived(source ? geometryChanged(source.settings, doc.project.settings) : false);
  const size = (s: ProjectSettings) =>
    localizeDecimals(`${formatLength(s.width, s.unit, s.dpi)} × ${formatLength(s.height, s.unit, s.dpi)}`);

  const chapter = $derived(doc.project.chapters.find((c) => c.id === chapterId));
  const pageNumber = $derived(new Map(orderedPageIds(doc.project).map((id, i) => [id, i + 1])));
  const chapterOptions = $derived(
    doc.project.chapters.map((c) => ({ value: c.id, label: c.title || tr('Untitled'), raw: true })),
  );
  const positionOptions = $derived([
    { value: 'start', label: 'At the start' },
    ...(chapter?.pageIds ?? []).map((id) => ({
      value: `after:${id}`,
      label: `After page ${pageNumber.get(id)}`,
    })),
    { value: 'end', label: 'At the end' },
  ]);
  const index = $derived.by(() => {
    if (!chapter || position === 'start') return 0;
    const i = position.startsWith('after:') ? chapter.pageIds.indexOf(position.slice(6) as PageId) : -1;
    return i >= 0 ? i + 1 : chapter.pageIds.length;
  });

  function close() {
    editor.importFile = null;
  }

  async function run() {
    if (!file || !pageTotal || busy) return;
    busy = true;
    try {
      const project = await storeCbpmFiles(file, new AssetService(getDatabase()));
      const done = doc.run(importProjectFile, {
        source: project,
        chapterIds: $state.snapshot(chapterIds),
        into:
          into === 'chapter' && chapter
            ? { kind: 'chapter', chapterId: chapter.id as ChapterId, index }
            : { kind: 'newChapters' },
      });
      if (!done) return;
      const first = done.pageIds[0];
      if (first) editor.openPage(first);
      toasts.show(
        `Imported ${done.pageIds.length} page${done.pageIds.length === 1 ? '' : 's'}${done.resized ? ', scaled to this page size' : ''}`,
      );
      close();
    } catch (err) {
      toasts.show(err instanceof Error ? err.message : 'Could not import the pages', { kind: 'error' });
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title={tr('Import pages')} width="520px" dismissible={!busy} onclose={close}>
  {#if file && source}
    <p class="lead">
      {tr('From')} <strong>{file.manifest.name}</strong>
      {tr('· {0} page{1}', file.manifest.pageCount, file.manifest.pageCount === 1 ? '' : 's')}
    </p>

    <section aria-labelledby="{uid}-what">
      <h3 id="{uid}-what">{tr('Chapters')}</h3>
      <div class="chapters" role="group" aria-label={tr('Chapters to import')}>
        {#each source.chapters as c, i (c.id)}
          <Toggle
            label={`${i + 1}. ${c.title || tr('Untitled')} (${c.pageIds.length})`}
            checked={chapterIds.includes(c.id as ChapterId)}
            disabled={!c.pageIds.length}
            onchange={(on) =>
              (chapterIds = on
                ? source.chapters
                    .map((x) => x.id as ChapterId)
                    .filter((id) => id === c.id || chapterIds.includes(id))
                : chapterIds.filter((id) => id !== c.id))}
          />
        {/each}
      </div>
    </section>

    <section aria-labelledby="{uid}-where">
      <h3 id="{uid}-where">{tr('Put them')}</h3>
      <Tabs
        label={tr('Put them')}
        tabs={[
          { id: 'newChapters', label: tr('As new chapters') },
          { id: 'chapter', label: tr('Into a chapter') },
        ]}
        bind:value={into}
      />
      {#if into === 'chapter'}
        <div class="row">
          <Select
            label={tr('Chapter')}
            value={chapterId}
            options={chapterOptions}
            onchange={(v) => {
              chapterId = v;
              position = 'end';
            }}
          />
          <Select
            label={tr('Position')}
            value={position}
            options={positionOptions}
            onchange={(v) => (position = v)}
          />
        </div>
      {:else}
        <p class="note">{tr('The chapters are added after the last one, with their titles and colors.')}</p>
      {/if}
    </section>

    {#if resized}
      <p class="note warn" role="note">
        {tr(
          "These pages are {0}; this comic's pages are {1}. They will be scaled to fit.",
          size(source.settings),
          size(doc.project.settings),
        )}
      </p>
    {/if}
    {#if file.missing.length}
      <p class="note warn" role="note">
        {tr(
          '{0} image{1} missing from the file and will show as empty.',
          file.missing.length,
          file.missing.length === 1 ? ' is' : 's are',
        )}
      </p>
    {/if}
  {/if}

  {#snippet footer()}
    <Button variant="ghost" disabled={busy} onclick={close}>{tr('Cancel')}</Button>
    <Button variant="primary" disabled={!pageTotal || busy} onclick={run}>
      {tr('Import {0} page{1}', pageTotal, pageTotal === 1 ? '' : 's')}
    </Button>
  {/snippet}
</Modal>

<style>
  .lead {
    margin: 0 0 var(--space-3);
  }
  h3 {
    margin: var(--space-3) 0 var(--space-2);
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    color: var(--color-text-muted);
  }
  .chapters {
    display: grid;
    gap: var(--space-1);
    max-height: 220px;
    overflow: auto;
  }
  .row {
    display: flex;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .note {
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .warn {
    color: var(--color-warning);
  }
</style>
