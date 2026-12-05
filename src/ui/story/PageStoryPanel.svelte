<script lang="ts">
  import { setPageNotes, setPageStatus, setPageTags, setPageTitle } from '@core/commands';
  import {
    TAG_GROUPS,
    TAG_GROUP_LABELS,
    pageNumber,
    suggestTags,
    tagIndex,
    type PageId,
    type TagGroup,
  } from '@core/model';
  import { Panel, TagInput } from '../components';
  import { renderMarkdown } from '../lib/markdown';
  import { getDocumentContext } from '../stores/document.svelte';
  import StatusPicker from './StatusPicker.svelte';

  let { pageId }: { pageId: PageId } = $props();

  const doc = getDocumentContext();
  const uid = $props.id();
  const page = $derived(doc.project.pages[pageId]);
  const known = $derived(
    Object.fromEntries(TAG_GROUPS.map((g) => [g, tagIndex(doc.project, g).map((u) => u.tag)])) as Record<
      TagGroup,
      string[]
    >,
  );

  let previewNotes = $state(false);
  const placeholders: Record<TagGroup, string> = {
    characters: 'Who appears?',
    locations: 'Where does it happen?',
    events: 'Story beats',
  };
</script>

{#if page}
  <Panel title="Page {pageNumber(doc.project, pageId)}">
    <label class="field">
      <span>Title</span>
      <input
        type="text"
        placeholder="Untitled page"
        value={page.title}
        oninput={(e) => doc.run(setPageTitle, { pageId, title: e.currentTarget.value })}
        onblur={() => doc.store.breakMerge()}
      />
    </label>
    <StatusPicker
      value={page.status}
      onchange={(status) => doc.run(setPageStatus, { pageIds: [pageId], status })}
    />
    <div class="field">
      <div class="notes-head">
        <label for="{uid}-notes">Notes</label>
        <div class="seg" role="group" aria-label="Notes view">
          <button type="button" aria-pressed={!previewNotes} onclick={() => (previewNotes = false)}>
            Write
          </button>
          <button type="button" aria-pressed={previewNotes} onclick={() => (previewNotes = true)}>
            Preview
          </button>
        </div>
      </div>
      {#if previewNotes}
        <div class="preview" aria-label="Notes preview">
          {#if page.notes.trim()}
            <!-- renderMarkdown escapes all input and emits only a fixed set of tags. -->
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html renderMarkdown(page.notes)}
          {:else}
            <p class="empty">No notes yet.</p>
          {/if}
        </div>
      {:else}
        <textarea
          id="{uid}-notes"
          rows="7"
          placeholder="What happens on this page? Markdown works: **bold**, *italic*, - lists"
          value={page.notes}
          oninput={(e) => doc.run(setPageNotes, { pageId, notes: e.currentTarget.value })}
          onblur={() => doc.store.breakMerge()}></textarea>
      {/if}
    </div>
  </Panel>
  <Panel title="Tags">
    {#each TAG_GROUPS as group (group)}
      <TagInput
        label={TAG_GROUP_LABELS[group]}
        tags={page.tags[group]}
        tone="var(--color-tag-{group})"
        placeholder={placeholders[group]}
        suggest={(q, current) => suggestTags(known[group], q, current)}
        onchange={(tags) => doc.run(setPageTags, { pageId, group, tags })}
      />
    {/each}
  </Panel>
{/if}

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .field input,
  .field textarea {
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font-size: var(--text-md);
    resize: vertical;
  }
  .field input {
    height: var(--control-h-md);
  }
  .field input:focus,
  .field textarea:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .notes-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .seg {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
  }
  .seg button {
    height: 20px;
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  .seg button[aria-pressed='true'] {
    background: var(--color-surface-3);
    color: var(--color-text);
  }
  .preview {
    min-height: 120px;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    font-size: var(--text-md);
    line-height: 1.5;
    color: var(--color-text);
  }
  .preview :global(:is(p, ul, ol, blockquote, h3, h4, h5)) {
    margin: 0 0 var(--space-3);
  }
  .preview :global(:is(ul, ol)) {
    padding-left: var(--space-7);
  }
  .preview :global(blockquote) {
    padding-left: var(--space-4);
    border-left: 2px solid var(--color-border-strong);
    color: var(--color-text-muted);
  }
  .preview :global(code) {
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    font-size: 0.92em;
  }
  .preview .empty {
    color: var(--color-text-subtle);
  }
</style>
