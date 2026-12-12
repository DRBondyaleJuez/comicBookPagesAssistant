<script lang="ts">
  import { locale, formatDate, localizeDecimals, tr, tx } from '@ui/i18n';
  import CircleAlert from '@lucide/svelte/icons/circle-alert';
  import CloudCheck from '@lucide/svelte/icons/cloud-check';
  import FolderSync from '@lucide/svelte/icons/folder-sync';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Scale from '@lucide/svelte/icons/scale';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import { weightLevel } from '@core/metrics';
  import { chaptersText, formatBytes, pagesText, wordsText } from '../lib/format';
  import { getWeightContext } from '../stores/weight.svelte';
  import { fromMm, pageCount } from '@core/model';
  import { pageWords } from '@core/lettering';
  import AgentChip from '../agent/AgentChip.svelte';
  import { Kbd, tooltip } from '../components';
  import { isMac } from '../stores/keymap.svelte';
  import { TOOL_HINTS } from './tools';
  import { getDocumentContext } from '../stores/document.svelte';
  import { PX_PER_MM_AT_100, getEditorContext } from '../stores/editor.svelte';
  import { getSessionContext } from '../stores/session.svelte';
  import { storageFull } from '../stores/storageFull.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const session = getSessionContext();

  const settings = $derived(doc.project.settings);
  const precision = $derived(settings.unit === 'px' ? 0 : settings.unit === 'in' ? 2 : 1);
  const cursorText = $derived.by(() => {
    const c = editor.cursor;
    if (!c) return '–';
    const f = (mm: number) => localizeDecimals(fromMm(mm, settings.unit, settings.dpi).toFixed(precision));
    return `${f(c.x)}${locale.current === 'es' ? ';' : ','} ${f(c.y)} ${settings.unit}`;
  });

  const weights = getWeightContext();
  const total = $derived(weights.weight?.total ?? 0);
  const level = $derived(weightLevel(total));
  const levelText = { light: '', heavy: 'Heavy', 'very-heavy': 'Very heavy' } as const;

  const words = $derived.by(() => {
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    return page ? pageWords(page, settings, doc.project.wordLimits) : null;
  });

  const MODIFIER_LABELS: Record<string, string> = isMac
    ? { Mod: '⌘', Shift: '⇧', Alt: '⌥' }
    : { Mod: 'Ctrl' };
  const hints = $derived(editor.view === 'canvas' ? TOOL_HINTS[editor.tool] : []);

  const saveText = {
    saved: 'Saved',
    saving: 'Saving…',
    unsaved: 'Unsaved changes',
    error: 'Could not save',
  } as const;
  const saveIcons = { saved: CloudCheck, saving: LoaderCircle, unsaved: Pencil, error: CircleAlert } as const;
  const SaveIcon = $derived(saveIcons[session.saveState]);

  const link = $derived(session.linkStatus);
  const linkText = $derived(
    link.state === 'paused'
      ? `Allow saving to ${link.folder}`
      : link.state === 'writing'
        ? `Writing ${link.file}…`
        : link.state === 'error'
          ? `Could not write to ${link.folder}`
          : `${link.folder}/${link.file}`,
  );
  const linkTip = $derived(
    link.state === 'paused'
      ? 'The browser needs your permission again to write the linked file. Click to allow it.'
      : link.state === 'error'
        ? `${tx(link.error ?? '')} ${tr('Click to try again.')}`
        : link.savedAt
          ? `Linked folder. Written at ${formatDate(link.savedAt, { timeStyle: 'short' })}. Click to write now.`
          : 'Linked folder: autosave also writes this file. Click to write now.',
  );
  function onLinkClick() {
    if (link.state === 'paused') void session.link.resume();
    else void session.link.writeNow();
  }
</script>

<footer class="statusbar">
  <span>{pagesText(pageCount(doc.project))} · {chaptersText(doc.project.chapters.length)}</span>
  <span class="sep"></span>
  <span class="mono" aria-label={tr('Cursor position')}>{cursorText}</span>
  <span class="sep"></span>
  <span class="mono">{Math.round((editor.zoom / PX_PER_MM_AT_100) * 100)}%</span>
  {#if words}
    <span class="sep"></span>
    <span
      class:warn={words.overPage || words.overBalloons.length > 0}
      use:tooltip={{
        text: tr(
          'Limit {0} per page, {1} per balloon',
          doc.project.wordLimits.page,
          doc.project.wordLimits.balloon,
        ),
        placement: 'top',
      }}
    >
      {wordsText(words.total)}
    </span>
  {/if}
  {#if hints.length}
    <span class="sep"></span>
    <span class="hints" data-testid="tool-hints">
      {#each hints as h (h.keys + h.text)}
        <span><Kbd>{MODIFIER_LABELS[h.keys] ?? h.keys}</Kbd> {tx(h.text)}</span>
      {/each}
    </span>
  {/if}
  <span class="spacer"></span>
  <AgentChip />
  <button
    type="button"
    class="chip"
    class:heavy={level === 'heavy'}
    class:very-heavy={level === 'very-heavy'}
    aria-pressed={editor.weightOpen}
    aria-label={tr(
      'Comic size {0}{1}',
      formatBytes(total),
      levelText[level] ? ` (${tx(levelText[level]).toLowerCase()})` : '',
    )}
    use:tooltip={{
      text: tr('Comic size: data, images and fonts. Click for the weight dashboard.'),
      placement: 'top',
    }}
    onclick={() => (editor.weightOpen = !editor.weightOpen)}
  >
    {#if level === 'light'}
      <Scale size={12} aria-hidden="true" />
    {:else}
      <TriangleAlert size={12} aria-hidden="true" />
      {levelText[level]} ·
    {/if}
    {formatBytes(total)}
  </button>
  {#if link.state !== 'off'}
    <button
      type="button"
      class="link"
      class:warn={link.state === 'error'}
      class:attention={link.state === 'paused'}
      use:tooltip={{ text: tx(linkTip), placement: 'top' }}
      onclick={onLinkClick}
      data-testid="folder-link"
    >
      <FolderSync size={12} aria-hidden="true" />
      {tx(linkText)}
    </button>
  {/if}
  {#if session.saveState === 'error'}
    <button
      type="button"
      class="link save warn"
      use:tooltip={{
        text: `${tx(session.saveError ?? '')}. ${tr('Click to try again.')}`,
        placement: 'top',
      }}
      onclick={() => {
        if (storageFull.full) editor.weightOpen = true;
        void session.flush();
      }}
      data-testid="save-state"
    >
      <SaveIcon size={12} aria-hidden="true" />
      {tx(saveText.error)}
    </button>
  {:else}
    <span class="save" data-testid="save-state">
      <SaveIcon size={12} aria-hidden="true" />
      {tx(saveText[session.saveState])}
    </span>
  {/if}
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
  .hints {
    display: flex;
    gap: var(--space-5);
    min-width: 0;
    overflow: hidden;
  }
  .hints span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .chip,
  .save,
  .link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .chip {
    padding: 1px var(--space-4);
    border: none;
    border-radius: var(--radius-full);
    background: var(--color-surface-2);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .chip:hover,
  .chip[aria-pressed='true'] {
    background: var(--color-surface-3);
    color: var(--color-text);
  }
  .chip.heavy {
    box-shadow: inset 0 0 0 1px var(--color-warning);
    color: var(--color-text);
  }
  .chip.very-heavy {
    box-shadow: inset 0 0 0 1px var(--color-danger);
    color: var(--color-text);
  }
  .link {
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 1px var(--space-3);
    border: none;
    border-radius: var(--radius-full);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .link:hover {
    background: var(--color-surface-2);
    color: var(--color-text);
  }
  .link.attention {
    background: var(--color-accent-soft);
    color: var(--color-text);
  }
  .warn {
    color: var(--color-danger);
  }
</style>
