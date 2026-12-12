<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { untrack } from 'svelte';
  import HardDrive from '@lucide/svelte/icons/hard-drive';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';
  import { renameProject, setContainmentDefault, setWordLimits, updateSettings } from '@core/commands';
  import { BALLOON_KINDS, builtInContainment } from '@core/balloons';
  import { ADAPT_MODES, adaptPage, geometryChanged, type AdaptMode } from '@core/layout';
  import {
    checkSettings,
    type Containment,
    type ContainmentTarget,
    type Page,
    type ProjectSettings,
    type ReadingDirection,
  } from '@core/model';
  import {
    persistenceStatus,
    requestPersistence,
    storageEstimate,
    type PersistenceStatus,
    type StorageEstimate,
  } from '@services/storage';
  import { Button, Modal, NumberField, PageThumbnail, Select, Toggle, toasts } from '../components';
  import { formatBytes } from '../lib/format';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import PageFormatForm from './PageFormatForm.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const uid = $props.id();

  const MODES: Record<AdaptMode, { title: string; hint: string }> = {
    scale: {
      title: 'Scale proportionally',
      hint: 'Everything shrinks or grows together and stays centered.',
    },
    keep: {
      title: 'Keep positions',
      hint: 'Elements stay put, anchored top-left. Panels follow the new borders.',
    },
    refit: {
      title: 'Re-fit layout',
      hint: 'Panels stretch to the new live area; free elements follow and keep their shape.',
    },
  };

  const directions: { value: ReadingDirection; label: string }[] = [
    { value: 'ltr', label: 'Left to right' },
    { value: 'rtl', label: 'Right to left (manga)' },
  ];

  const PLACEMENT_TARGETS: { value: ContainmentTarget; label: string }[] = [
    ...BALLOON_KINDS.map((k) => ({ value: k.kind, label: k.label })),
    { value: 'text', label: 'Text' },
  ];
  const PLACEMENTS: { value: Containment; label: string }[] = [
    { value: 'float', label: 'Float above' },
    { value: 'contain', label: 'Keep inside' },
    { value: 'clip', label: 'Clip by edge' },
  ];
  const effectivePlacement = (t: ContainmentTarget) =>
    doc.project.containmentDefaults[t] ?? builtInContainment(t);
  const currentPlacements = () =>
    Object.fromEntries(PLACEMENT_TARGETS.map((t) => [t.value, effectivePlacement(t.value)])) as Record<
      ContainmentTarget,
      Containment
    >;

  let name = $state('');
  let placement = $state(currentPlacements());
  let limits = $state({ ...doc.project.wordLimits });
  let original = $state.raw<ProjectSettings>(doc.project.settings);
  let settings = $state<ProjectSettings>(structuredClone(doc.project.settings));
  let mode = $state<AdaptMode>('refit');
  let persistence = $state<PersistenceStatus | null>(null);
  let estimate = $state<StorageEstimate | null>(null);

  $effect(() => {
    if (!open) return;
    untrack(() => {
      name = doc.project.name;
      original = doc.project.settings;
      settings = structuredClone(doc.project.settings);
      placement = currentPlacements();
      limits = { ...doc.project.wordLimits };
      mode = 'refit';
    });
    void refreshStorage();
  });

  async function refreshStorage() {
    [persistence, estimate] = await Promise.all([persistenceStatus(), storageEstimate()]);
  }

  async function askPersistence() {
    persistence = await requestPersistence();
    toasts.show(
      persistence === 'persistent'
        ? 'Storage is now persistent'
        : 'The browser declined. Installing the app or bookmarking the site often helps.',
      { kind: persistence === 'persistent' ? 'success' : 'warning' },
    );
  }

  const draft = $derived($state.snapshot(settings));
  const issues = $derived(checkSettings(draft));
  const reshaped = $derived(geometryChanged(original, draft));
  const settingsChanged = $derived(JSON.stringify(draft) !== JSON.stringify(original));
  const nameChanged = $derived(name.trim() !== '' && name.trim() !== doc.project.name);
  const placementChanges = $derived(
    PLACEMENT_TARGETS.filter((t) => placement[t.value] !== effectivePlacement(t.value)).map((t) => t.value),
  );
  const limitsChanged = $derived(
    limits.balloon !== doc.project.wordLimits.balloon || limits.page !== doc.project.wordLimits.page,
  );
  const canApply = $derived(
    issues.length === 0 &&
      name.trim() !== '' &&
      (settingsChanged || nameChanged || placementChanges.length > 0 || limitsChanged),
  );

  const currentPage = $derived(editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined);
  const previews = $derived.by(() => {
    if (!reshaped || !currentPage || issues.length) return null;
    const result = {} as Record<AdaptMode, Page>;
    for (const m of ADAPT_MODES) {
      const copy = structuredClone(currentPage);
      adaptPage(copy, original, draft, m);
      result[m] = copy;
    }
    return result;
  });

  function apply() {
    if (!canApply) return;
    const before = doc.project;
    doc.transaction(reshaped ? 'Change page format' : 'Project settings', (tx) => {
      if (nameChanged) tx.run(renameProject, { name: name.trim() });
      if (settingsChanged) tx.run(updateSettings, { patch: draft, adapt: mode });
      if (limitsChanged) {
        tx.run(setWordLimits, {
          balloon: Math.max(1, Math.round(limits.balloon)),
          page: Math.max(1, Math.round(limits.page)),
        });
      }
      for (const target of placementChanges) {
        const containment = placement[target];
        tx.run(setContainmentDefault, {
          target,
          containment: containment === builtInContainment(target) ? null : containment,
        });
      }
    });
    if (doc.project !== before) open = false;
  }
</script>

<Modal bind:open title={tr('Project settings')} width="760px">
  <div class="body">
    <section class="general">
      <label class="field" for="{uid}-name">
        <span>{tr('Name')}</span>
        <input id="{uid}-name" bind:value={name} maxlength="200" autocomplete="off" />
      </label>
      <Select label={tr('Reading direction')} bind:value={settings.readingDirection} options={directions} />
      <Toggle
        bind:checked={settings.firstPageAlone}
        label={settings.readingDirection === 'rtl'
          ? tr('Page 1 sits alone (on the left); spreads start at page 2')
          : tr('Page 1 is a right-hand page; spreads start at page 2')}
      />
    </section>

    <PageFormatForm bind:settings />

    {#if reshaped}
      <section class="adapt" aria-labelledby="{uid}-adapt">
        <h3 id="{uid}-adapt">{tr('How should existing pages adapt?')}</h3>
        <div class="modes" role="radiogroup" aria-labelledby="{uid}-adapt">
          {#if currentPage}
            <figure class="before">
              <span class="thumb" style:aspect-ratio="{original.width} / {original.height}">
                <PageThumbnail page={currentPage} settings={original} />
              </span>
              <figcaption>{tr('Now')}</figcaption>
            </figure>
          {/if}
          {#each ADAPT_MODES as m (m)}
            <label class="mode" class:selected={mode === m}>
              <input type="radio" name="{uid}-mode" value={m} bind:group={mode} />
              <span class="thumb" style:aspect-ratio="{draft.width} / {draft.height}">
                {#if previews}<PageThumbnail
                    page={previews[m]}
                    settings={draft}
                    label={tr('{0} preview', tx(MODES[m].title))}
                  />{/if}
              </span>
              <strong>{tx(MODES[m].title)}</strong>
              <small>{tx(MODES[m].hint)}</small>
            </label>
          {/each}
        </div>
        <p class="note">
          {tr('Applies to all {0} pages as one undoable step.', Object.keys(doc.project.pages).length)}
        </p>
      </section>
    {/if}

    <section aria-labelledby="{uid}-placement">
      <h3 id="{uid}-placement">{tr('Lettering placement')}</h3>
      <div class="placements">
        {#each PLACEMENT_TARGETS as t (t.value)}
          <Select label={t.label} bind:value={placement[t.value]} options={PLACEMENTS} />
        {/each}
      </div>
      <p class="note">
        {tr('How new balloons and text sit in the panel they are placed on. Existing ones keep theirs.')}
      </p>
      <div class="placements">
        <NumberField
          label={tr('Words per balloon')}
          min={1}
          step={1}
          precision={0}
          value={limits.balloon}
          onchange={(v) => (limits.balloon = Math.max(1, Math.round(v)))}
        />
        <NumberField
          label={tr('Words per page')}
          min={1}
          step={10}
          precision={0}
          value={limits.page}
          onchange={(v) => (limits.page = Math.max(1, Math.round(v)))}
        />
      </div>
      <p class="note">{tr('Pages and balloons with more words than this get a warning.')}</p>
    </section>

    <section class="storage" aria-label={tr('Storage')}>
      <span class="icon">
        {#if persistence === 'persistent'}
          <ShieldCheck size={18} aria-hidden="true" />
        {:else}
          <HardDrive size={18} aria-hidden="true" />
        {/if}
      </span>
      <div class="text">
        <strong>
          {persistence === 'persistent'
            ? tr('Persistent storage')
            : persistence === 'unsupported'
              ? tr('Storage persistence not supported')
              : tr('Best-effort storage')}
        </strong>
        <small>
          {persistence === 'persistent'
            ? tr('The browser will not clear your comics to free up space.')
            : tr('The browser may clear site data when the disk is low. Export backups regularly.')}
          {#if estimate}
            {tr('Using {0} of {1}.', formatBytes(estimate.usage), formatBytes(estimate.quota))}
          {/if}
        </small>
      </div>
      {#if persistence === 'best-effort'}
        <Button size="sm" onclick={askPersistence}>{tr('Request persistent storage')}</Button>
      {/if}
    </section>
  </div>

  {#snippet footer()}
    <Button variant="ghost" onclick={() => (open = false)}>{tr('Cancel')}</Button>
    <Button variant="primary" disabled={!canApply} onclick={apply}>{tr('Apply')}</Button>
  {/snippet}
</Modal>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
  }
  .general {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
    gap: var(--space-6);
    align-items: end;
  }
  .general :global(.toggle) {
    grid-column: 1 / -1;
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
  h3 {
    margin-bottom: var(--space-4);
    font-size: var(--text-md);
    font-weight: var(--weight-semibold);
  }
  .modes {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-4);
  }
  .before,
  .mode {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    text-align: center;
  }
  .before {
    background: var(--color-surface-2);
  }
  .before figcaption {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .mode {
    border: 1px solid var(--color-border);
    cursor: pointer;
  }
  .mode:hover {
    border-color: var(--color-border-strong);
  }
  .mode.selected {
    border-color: var(--color-accent);
    background: var(--color-accent-soft);
  }
  .mode:has(input:focus-visible) {
    outline: 2px solid var(--color-focus);
    outline-offset: 2px;
  }
  .mode input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .mode strong {
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  .mode small {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .thumb {
    display: block;
    height: 110px;
    max-width: 100%;
    margin-bottom: var(--space-2);
    box-shadow:
      0 0 0 1px var(--color-border),
      var(--shadow-sm);
  }
  .placements {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-4);
  }
  .note {
    margin-top: var(--space-3);
    font-size: var(--text-sm);
    color: var(--color-text-subtle);
  }
  .storage {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-5);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
  }
  .storage .icon {
    display: inline-grid;
    color: var(--color-text-muted);
  }
  .storage .text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: var(--text-sm);
  }
  .storage small {
    color: var(--color-text-muted);
  }
</style>
