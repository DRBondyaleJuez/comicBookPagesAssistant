<script lang="ts">
  import CircleAlert from '@lucide/svelte/icons/circle-alert';
  import CloudCheck from '@lucide/svelte/icons/cloud-check';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Scale from '@lucide/svelte/icons/scale';
  import { fromMm, pageCount } from '@core/model';
  import { pageWords } from '@core/lettering';
  import { tooltip } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { PX_PER_MM_AT_100, getEditorContext } from '../stores/editor.svelte';
  import { getSessionContext } from '../stores/session.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const session = getSessionContext();

  const settings = $derived(doc.project.settings);
  const precision = $derived(settings.unit === 'px' ? 0 : settings.unit === 'in' ? 2 : 1);
  const cursorText = $derived.by(() => {
    const c = editor.cursor;
    if (!c) return '–';
    const f = (mm: number) => fromMm(mm, settings.unit, settings.dpi).toFixed(precision);
    return `${f(c.x)}, ${f(c.y)} ${settings.unit}`;
  });

  // Rough JSON size until the weight dashboard (Phase 7) measures assets too.
  const jsonBytes = $derived(new Blob([JSON.stringify(doc.project)]).size);
  const weight = $derived(
    jsonBytes < 1024
      ? `${jsonBytes} B`
      : jsonBytes < 1024 ** 2
        ? `${(jsonBytes / 1024).toFixed(1)} KB`
        : `${(jsonBytes / 1024 ** 2).toFixed(1)} MB`,
  );

  const words = $derived.by(() => {
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    return page ? pageWords(page, settings, doc.project.wordLimits) : null;
  });

  const saveText = {
    saved: 'Saved',
    saving: 'Saving…',
    unsaved: 'Unsaved changes',
    error: 'Could not save',
  } as const;
  const saveIcons = { saved: CloudCheck, saving: LoaderCircle, unsaved: Pencil, error: CircleAlert } as const;
  const SaveIcon = $derived(saveIcons[session.saveState]);
</script>

<footer class="statusbar">
  <span>{pageCount(doc.project)} pages · {doc.project.chapters.length} chapters</span>
  <span class="sep"></span>
  <span class="mono" aria-label="Cursor position">{cursorText}</span>
  <span class="sep"></span>
  <span class="mono">{Math.round((editor.zoom / PX_PER_MM_AT_100) * 100)}%</span>
  {#if words}
    <span class="sep"></span>
    <span
      class:warn={words.overPage || words.overBalloons.length > 0}
      use:tooltip={{
        text: `Limit ${doc.project.wordLimits.page} per page, ${doc.project.wordLimits.balloon} per balloon`,
        placement: 'top',
      }}
    >
      {words.total} words
    </span>
  {/if}
  <span class="spacer"></span>
  <span class="chip" use:tooltip={{ text: 'Project data size (images not included yet)', placement: 'top' }}>
    <Scale size={12} aria-hidden="true" />
    {weight}
  </span>
  <span
    class="save"
    class:warn={session.saveState === 'error'}
    use:tooltip={session.saveError ? { text: session.saveError, placement: 'top' } : undefined}
    data-testid="save-state"
  >
    <SaveIcon size={12} aria-hidden="true" />
    {saveText[session.saveState]}
  </span>
</footer>

<style>
  .statusbar {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    height: var(--statusbar-h);
    padding: 0 var(--space-6);
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .mono {
    font-variant-numeric: tabular-nums;
  }
  .sep {
    width: 1px;
    height: 12px;
    background: var(--color-border);
  }
  .spacer {
    flex: 1;
  }
  .chip,
  .save {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .chip {
    padding: 1px var(--space-4);
    border-radius: var(--radius-full);
    background: var(--color-surface-2);
  }
  .warn {
    color: var(--color-danger);
  }
</style>
