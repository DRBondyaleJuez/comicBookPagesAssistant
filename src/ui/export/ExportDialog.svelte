<script lang="ts">
  import { localizeDecimals, tr, tx } from '@ui/i18n';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Save from '@lucide/svelte/icons/save';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { deleteExportPreset, saveExportPreset } from '@core/commands';
  import {
    BUILTIN_EXPORT_PRESETS,
    DEFAULT_EXPORT_SETTINGS,
    DPI_PRESETS,
    NAME_TOKENS,
    canvasFits,
    documentFileName,
    documentPages,
    exportFiles,
    isDocumentFormat,
    formatHasAlpha,
    formatHasQuality,
    maxDpi,
    renderArea,
    safeFileName,
    scopePageIds,
    type ExportFile,
    type ExportScope,
  } from '@core/export';
  import type { ChapterId, ExportFormat, ExportPresetId, ExportSettings } from '@core/model';
  import {
    ExportError,
    PageRenderer,
    exportDocument,
    exportImages,
    downloadBlob,
    getExportFolders,
    writeFile,
    type ExportPrefs,
    type ExportProgress,
    type ExportResult,
  } from '@services/export';
  import { CBPM_EXTENSION } from '@core/files';
  import { writeCbpm } from '@services/files';
  import { AssetService, getDatabase } from '@services/storage';
  import {
    Button,
    IconButton,
    Modal,
    NumberField,
    Select,
    Slider,
    Tabs,
    Toggle,
    toasts,
  } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getAssetManager } from '../stores/assets.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const folders = getExportFolders();
  const uid = $props.id();

  // ---------- choices ----------
  let settings = $state<ExportSettings>({ ...DEFAULT_EXPORT_SETTINGS });
  let scopeKind = $state<ExportPrefs['scope']>('project');
  let chapterIds = $state<ChapterId[]>([]);
  let destination = $state<ExportPrefs['destination']>('folder');
  let folder = $state<FileSystemDirectoryHandle | null>(null);
  let presetName = $state('');
  let canUseFolders = $state(folders.supported());
  /** The .cbpm tab: pages with their layers, images and fonts, to open or import again. */
  let native = $state(false);

  // Load the last choices for this project each time the dialog opens.
  let loadedFor: string | null = null;
  $effect(() => {
    if (!open) {
      loadedFor = null;
      return;
    }
    const projectId = doc.project.id;
    if (loadedFor === projectId) return;
    loadedFor = projectId;
    phase = 'setup';
    native = editor.exportNative;
    editor.exportNative = false;
    const chapterId = editor.exportChapterId;
    editor.exportChapterId = null;
    canUseFolders = folders.supported();
    chapterIds = chapterId ? [chapterId] : doc.project.chapters.map((c) => c.id as ChapterId);
    if (chapterId) scopeKind = 'chapters';
    void folders.prefs(projectId).then((prefs) => {
      if (!prefs) return;
      settings = { ...prefs.settings };
      if (!chapterId) scopeKind = prefs.scope;
      destination = prefs.destination;
    });
    if (canUseFolders) void folders.remembered(projectId).then((h) => (folder = h));
  });

  const selectedPages = $derived(editor.selectedPageIds.filter((id) => doc.project.pages[id]));
  const scopeOptions = $derived([
    { value: 'page', label: 'Current page' },
    ...(selectedPages.length > 1
      ? [{ value: 'selected', label: `Selected pages (${selectedPages.length})` }]
      : []),
    { value: 'chapters', label: 'Chapters…' },
    { value: 'project', label: 'Whole comic' },
  ]);
  const scope = $derived.by((): ExportScope => {
    if (scopeKind === 'page' && editor.currentPageId)
      return { kind: 'pages', pageIds: [editor.currentPageId] };
    if (scopeKind === 'selected' && selectedPages.length > 1)
      return { kind: 'pages', pageIds: selectedPages };
    if (scopeKind === 'chapters') return { kind: 'chapters', chapterIds };
    return { kind: 'project' };
  });
  const files = $derived(exportFiles(doc.project, scope, settings));
  // PDF and CBZ: one file holding every page.
  const isDoc = $derived(!native && isDocumentFormat(settings.format));
  const docPages = $derived(isDoc ? documentPages(doc.project, scope, settings) : []);
  const docName = $derived(isDoc ? documentFileName(doc.project, scope, settings) : '');
  const nativePages = $derived(native ? scopePageIds(doc.project, scope).length : 0);
  const nativeName = $derived.by(() => {
    if (!native) return '';
    const p = doc.project;
    let suffix = '';
    if (scope.kind === 'chapters' && scope.chapterIds.length === 1) {
      const c = p.chapters.find((x) => x.id === scope.chapterIds[0]);
      suffix = ` - ${c?.title || 'chapter'}`;
    } else if (scope.kind === 'chapters' && scope.chapterIds.length < p.chapters.length) {
      suffix = ` - ${scope.chapterIds.length} chapters`;
    } else if (scope.kind === 'pages') {
      suffix = nativePages === 1 ? ' - 1 page' : ` - ${nativePages} pages`;
    }
    return `${safeFileName(p.name + suffix, 'comic')}.${CBPM_EXTENSION}`;
  });
  const pageCount = $derived(native ? nativePages : isDoc ? docPages.length : files.length);
  const useZip = $derived(!canUseFolders || destination === 'zip');

  const area = $derived(renderArea(doc.project.settings, settings.dpi, settings.includeBleed));
  const fits = $derived(canvasFits(area.width, area.height));
  const highest = $derived(maxDpi(doc.project.settings, settings.includeBleed));

  const formatTabs: { id: ExportFormat | 'cbpm'; label: string }[] = [
    { id: 'png', label: 'PNG' },
    { id: 'jpeg', label: 'JPG' },
    { id: 'webp', label: 'WebP' },
    { id: 'pdf', label: 'PDF' },
    { id: 'cbz', label: 'CBZ' },
    { id: 'cbpm', label: '.cbpm' },
  ];
  const formatTab = $derived<ExportFormat | 'cbpm'>(native ? 'cbpm' : settings.format);
  function chooseFormat(id: ExportFormat | 'cbpm') {
    native = id === 'cbpm';
    if (id !== 'cbpm') settings.format = id;
  }
  const DOC_TOKENS = new Set(['project', 'chapter', 'chapterNo', 'title', 'date']);
  const tokens = $derived(isDoc ? NAME_TOKENS.filter((t) => DOC_TOKENS.has(t.token)) : NAME_TOKENS);
  const dpiOptions = [
    ...DPI_PRESETS.map((p) => ({ value: String(p.dpi), label: p.label })),
    { value: 'custom', label: 'Custom…' },
  ];
  let customDpi = $state(false);
  const dpiChoice = $derived(
    !customDpi && DPI_PRESETS.some((p) => p.dpi === settings.dpi) ? String(settings.dpi) : 'custom',
  );

  // ---------- presets ----------
  const presets = $derived([
    ...BUILTIN_EXPORT_PRESETS.map((p) => ({ ...p, builtin: true })),
    ...doc.project.exportPresets.map((p) => ({ ...p, builtin: false })),
  ]);
  const same = (a: ExportSettings, b: ExportSettings) =>
    (Object.keys(a) as (keyof ExportSettings)[]).every((k) => a[k] === b[k]);
  const activePreset = $derived(presets.find((p) => same(p.settings, settings)));
  const presetOptions = $derived([
    ...(activePreset ? [] : [{ value: '', label: 'Custom settings' }]),
    ...presets.map((p) => ({ value: p.id, label: p.name, raw: !p.id.startsWith('builtin') })),
  ]);
  function applyPreset(id: string) {
    const p = presets.find((x) => x.id === id);
    if (p) {
      settings = { ...p.settings };
      customDpi = false;
    }
  }
  function savePreset() {
    const name = presetName.trim();
    if (!name) return;
    const done = doc.run(saveExportPreset, { name, settings: { ...settings } });
    if (done) {
      toasts.show(`Saved preset "${name}"`);
      presetName = '';
    }
  }
  function deletePreset() {
    if (activePreset && !activePreset.builtin) {
      doc.run(deleteExportPreset, { id: activePreset.id as ExportPresetId });
    }
  }

  // ---------- names ----------
  let nameInput: HTMLInputElement | undefined = $state();
  function insertToken(token: string) {
    const el = nameInput;
    const text = `{${token}}`;
    const key = isDoc ? 'documentName' : 'nameTemplate';
    if (!el) {
      settings[key] += text;
      return;
    }
    const start = el.selectionStart ?? settings[key].length;
    const end = el.selectionEnd ?? start;
    settings[key] = settings[key].slice(0, start) + text + settings[key].slice(end);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  }

  // ---------- running ----------
  let phase = $state<'setup' | 'running' | 'done'>('setup');
  let progress = $state<ExportProgress | null>(null);
  let result = $state<ExportResult | null>(null);
  let controller: AbortController | null = null;

  async function chooseFolder() {
    try {
      const picked = await folders.choose(doc.project.id);
      if (picked) folder = picked;
    } catch (err) {
      toasts.show(err instanceof Error ? err.message : 'Could not open that folder', { kind: 'error' });
    }
  }

  async function start() {
    if (!pageCount || (!native && !fits)) return;
    const projectId = doc.project.id;
    let target: Parameters<typeof exportImages>[3];
    if (useZip) {
      target = { kind: 'zip', name: doc.project.name };
    } else {
      let handle = folder;
      if (!handle) handle = folder = await folders.choose(projectId);
      if (!handle) return;
      if (!(await folders.ensureAccess(handle))) {
        toasts.show(`No permission to save into "${handle.name}"`, { kind: 'error' });
        return;
      }
      target = { kind: 'folder', handle };
    }
    void folders.savePrefs(projectId, { settings: $state.snapshot(settings), scope: scopeKind, destination });

    if (native) {
      await saveNative(target);
      return;
    }
    const project = doc.project;
    const list: ExportFile[] = $state.snapshot(files) as ExportFile[];
    const renderer = new PageRenderer({ resolveUrl: (hash) => getAssetManager().imageUrl(hash) });
    controller = new AbortController();
    phase = 'running';
    progress = { done: 0, total: pageCount, current: null, fraction: 0 };
    const run = { renderer, signal: controller.signal, onProgress: (p: ExportProgress) => (progress = p) };
    const chosen = $state.snapshot(settings);
    try {
      result = isDoc
        ? await exportDocument(project, $state.snapshot(docPages), docName, chosen, target, run)
        : await exportImages(project, list, chosen, target, run);
      phase = 'done';
    } catch (err) {
      phase = 'setup';
      if (err instanceof ExportError && err.code === 'aborted') toasts.show('Export cancelled');
      else toasts.show(err instanceof Error ? err.message : 'Export failed', { kind: 'error' });
    } finally {
      renderer.dispose();
      controller = null;
    }
  }

  async function saveNative(target: Parameters<typeof exportImages>[3]) {
    const project = doc.project;
    const name = nativeName;
    const pages = nativePages;
    const assets = new AssetService(getDatabase());
    phase = 'running';
    progress = { done: 0, total: pages, current: null, fraction: 0 };
    try {
      const { blob, missing } = await writeCbpm(project, $state.snapshot(scope) as ExportScope, (hash) =>
        assets.getBlob(hash),
      );
      if (target.kind === 'folder') await writeFile(target.handle, name, blob);
      else downloadBlob(blob, name);
      result = {
        files: 1,
        pages,
        bytes: blob.size,
        destination: target.kind === 'folder' ? `${target.handle.name}/${name}` : name,
        failed: [],
      };
      phase = 'done';
      if (missing.length) {
        toasts.show(
          `${missing.length} image${missing.length === 1 ? ' was' : 's were'} missing and left out`,
          {
            kind: 'warning',
          },
        );
      }
    } catch (err) {
      phase = 'setup';
      toasts.show(err instanceof Error ? err.message : 'Could not save the file', { kind: 'error' });
    }
  }

  function cancel() {
    controller?.abort();
  }

  function formatBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${localizeDecimals((n / 1024).toFixed(1))} KB`;
    return `${localizeDecimals((n / 1024 / 1024).toFixed(1))} MB`;
  }
</script>

<Modal
  bind:open
  title={tr('Export')}
  width="860px"
  dismissible={phase !== 'running'}
  onclose={() => {
    if (phase === 'running') cancel();
  }}
>
  {#if phase === 'setup'}
    {#if !native}
      <div class="presets">
        <Select
          label={tr('Preset')}
          value={activePreset?.id ?? ''}
          options={presetOptions}
          onchange={applyPreset}
          width="240px"
        />
        {#if activePreset && !activePreset.builtin}
          <IconButton
            icon={Trash2}
            size="sm"
            label={tr('Delete preset {0}', activePreset.name)}
            onclick={deletePreset}
          />
        {/if}
        <div class="save-preset">
          <input
            aria-label={tr('New preset name')}
            placeholder={tr('Name these settings…')}
            bind:value={presetName}
            onkeydown={(e) => e.key === 'Enter' && savePreset()}
          />
          <Button size="sm" icon={Save} disabled={!presetName.trim()} onclick={savePreset}>
            {tr('Save preset')}
          </Button>
        </div>
      </div>
    {/if}

    <div class="body">
      <section aria-labelledby="{uid}-what">
        <h3 id="{uid}-what">{tr('Pages')}</h3>
        <Select
          label={tr('Export')}
          value={scopeKind}
          options={scopeOptions}
          onchange={(v) => (scopeKind = v as ExportPrefs['scope'])}
        />
        {#if scopeKind === 'chapters'}
          <div class="chapters" role="group" aria-label={tr('Chapters to export')}>
            {#each doc.project.chapters as chapter, i (chapter.id)}
              <Toggle
                label={`${i + 1}. ${chapter.title || tr('Untitled')} (${chapter.pageIds.length})`}
                checked={chapterIds.includes(chapter.id as ChapterId)}
                onchange={(on) =>
                  (chapterIds = on
                    ? doc.project.chapters
                        .map((c) => c.id as ChapterId)
                        .filter((id) => id === chapter.id || chapterIds.includes(id))
                    : chapterIds.filter((id) => id !== chapter.id))}
              />
            {/each}
          </div>
        {/if}

        <h3>{tr('Format')}</h3>
        <Tabs label={tr('Format')} tabs={formatTabs} value={formatTab} onchange={chooseFormat} />
        {#if native}
          <p class="note">
            {tr(
              'A .{0} file keeps the pages editable: layouts, layers, lettering, images and fonts. Open it from the home screen, or import its pages into another comic.',
              CBPM_EXTENSION,
            )}
          </p>
        {/if}
        {#if isDoc}
          <Tabs
            label={tr('Pages stored as')}
            tabs={[
              { id: 'jpeg', label: tr('JPEG pages') },
              { id: 'png', label: tr('PNG pages (lossless)') },
            ]}
            bind:value={settings.pageImage}
          />
        {/if}
        {#if !native && formatHasQuality(settings)}
          <Slider
            label={tr('Quality')}
            min={10}
            max={100}
            unit="%"
            value={Math.round(settings.quality * 100)}
            defaultValue={92}
            oninput={(v) => (settings.quality = v / 100)}
          />
        {/if}
        {#if !native}
          <div class="row">
            <Select
              label={tr('Resolution')}
              value={dpiChoice}
              options={dpiOptions}
              onchange={(v) => {
                if (v === 'custom') customDpi = true;
                else {
                  customDpi = false;
                  settings.dpi = Number(v);
                }
              }}
            />
            {#if dpiChoice === 'custom'}
              <NumberField
                label={tr('DPI')}
                min={36}
                max={2400}
                step={1}
                precision={0}
                bind:value={settings.dpi}
              />
            {/if}
          </div>
          <Toggle label={tr('Include bleed')} bind:checked={settings.includeBleed} />
          {#if formatHasAlpha(settings) && settings.format !== 'pdf'}
            <Toggle label={tr('Transparent background')} bind:checked={settings.transparent} />
          {/if}
          {#if settings.format === 'pdf'}
            <Toggle label={tr('Crop marks')} bind:checked={settings.cropMarks} />
            <Toggle label={tr('Facing pages (spreads)')} bind:checked={settings.spreads} />
          {/if}
          {#if isDoc}
            <label class="field" for="{uid}-author">
              <span>{tr('Author')}</span>
              <input
                id="{uid}-author"
                bind:value={settings.author}
                autocomplete="off"
                placeholder={tr('Shown in readers')}
              />
            </label>
          {/if}
          <p class="note" class:warn={!fits}>
            {tr('{0} × {1} px per page', area.width, area.height)}
            {#if !fits}{tr(
                '· too big for the browser to draw; the most for this page is {0} DPI',
                highest,
              )}{/if}
          </p>
        {/if}
      </section>

      <section aria-labelledby="{uid}-where">
        <h3 id="{uid}-where">{tr('Destination')}</h3>
        {#if canUseFolders}
          <Tabs
            label={tr('Destination')}
            tabs={[
              { id: 'folder', label: tr('Folder') },
              { id: 'zip', label: isDoc || native ? tr('Download') : tr('ZIP download') },
            ]}
            bind:value={destination}
          />
        {/if}
        {#if useZip}
          <p class="note">
            {canUseFolders ? '' : `${tr('This browser cannot save into a folder.')} `}{native
              ? tr('The file downloads.')
              : isDoc
                ? tr('The {0} file downloads.', settings.format.toUpperCase())
                : tr('The pages download as one ZIP file.')}
          </p>
        {:else}
          <div class="folder">
            <span class="folder-name" title={folder?.name}>
              {folder ? folder.name : tr('No folder chosen yet')}
            </span>
            <Button size="sm" icon={FolderOpen} onclick={chooseFolder}>
              {folder ? tr('Change…') : tr('Choose folder…')}
            </Button>
          </div>
        {/if}
        {#if !native && settings.format !== 'pdf'}
          <Toggle
            label={settings.format === 'cbz'
              ? tr('Chapter folders inside the archive')
              : tr('A folder per chapter')}
            bind:checked={settings.chapterFolders}
          />
        {/if}

        {#if native}
          <h3>{tr('File name')}</h3>
          {#if pageCount}
            <ul class="examples" aria-label={tr('File names')}>
              <li>{nativeName}</li>
              <li class="more">{tr('{0} page{1}', pageCount, pageCount === 1 ? '' : 's')}</li>
            </ul>
          {:else}
            <p class="note warn">{tr('No pages to export.')}</p>
          {/if}
        {:else}
          <h3>{isDoc ? tr('File name') : tr('File names')}</h3>
          <label class="field" for="{uid}-name">
            <span>{tr('Name')}</span>
            {#if isDoc}
              <input
                id="{uid}-name"
                bind:this={nameInput}
                bind:value={settings.documentName}
                autocomplete="off"
                spellcheck="false"
              />
            {:else}
              <input
                id="{uid}-name"
                bind:this={nameInput}
                bind:value={settings.nameTemplate}
                autocomplete="off"
                spellcheck="false"
              />
            {/if}
          </label>
          <div class="tokens" role="group" aria-label={tr('Insert into the name')}>
            {#each tokens as t (t.token)}
              <button
                type="button"
                class="token"
                title={tx(t.label)}
                aria-label={tr('Insert {0}', tx(t.label).toLowerCase())}
                onclick={() => insertToken(t.token)}
              >
                {`{${t.token}}`}
              </button>
            {/each}
          </div>
          {#if !isDoc}
            <Toggle label={tr('Pad numbers with zeros (001, 002…)')} bind:checked={settings.zeroPad} />
          {/if}
          {#if isDoc && pageCount}
            <ul class="examples" aria-label={tr('File names')}>
              <li>{docName}</li>
              <li class="more">{tr('{0} page{1}', pageCount, pageCount === 1 ? '' : 's')}</li>
            </ul>
          {:else if !isDoc && files.length}
            <ul class="examples" aria-label={tr('File names')}>
              {#each files.slice(0, 4) as f (f.path)}
                <li>{f.path}</li>
              {/each}
              {#if files.length > 4}<li class="more">{tr('… and {0} more', files.length - 4)}</li>{/if}
            </ul>
          {:else}
            <p class="note warn">{tr('No pages to export.')}</p>
          {/if}
        {/if}
      </section>
    </div>
  {:else if phase === 'running' && progress}
    <div class="running" aria-live="polite">
      <progress max="1" value={progress.fraction} aria-label={tr('Export progress')}></progress>
      <p>
        {#if progress.current}
          {tr(
            'Rendering {0} of {1} · {2}',
            Math.min(progress.done + 1, progress.total),
            progress.total,
            isDoc ? tr('page {0}', progress.done + 1) : progress.current.path,
          )}
        {:else if native}
          {tr('Packing the .{0} file…', CBPM_EXTENSION)}
        {:else if isDoc}
          {settings.format === 'pdf' ? tr('Building the PDF…') : tr('Packing the CBZ…')}
        {:else}
          {useZip ? tr('Packing the ZIP…') : tr('Finishing…')}
        {/if}
      </p>
    </div>
  {:else if phase === 'done' && result}
    <div class="summary" role="status">
      <p>
        {#if result.pages !== undefined}
          <strong>{tr('Exported {0} page{1}', result.pages, result.pages === 1 ? '' : 's')}</strong>
          ({formatBytes(result.bytes)}) {useZip ? tr('as') : tr('to')} <strong>{result.destination}</strong>.
        {:else}
          <strong>{tr('Exported {0} file{1}', result.files, result.files === 1 ? '' : 's')}</strong>
          ({formatBytes(result.bytes)}) {useZip ? tr('as') : tr('to the folder')}
          <strong>{result.destination}</strong>.
        {/if}
      </p>
      {#if !useZip}
        <p class="note">
          {tr('Open the folder in your file manager to see {0}.', isDoc || native ? tr('it') : tr('them'))}
        </p>
      {/if}
      {#if result.failed.length}
        <ul class="failed" aria-label={tr('Pages that failed')}>
          {#each result.failed as f (f.file.path)}
            <li>{f.file.path}: {tx(f.message)}</li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    {#if phase === 'setup'}
      <Button variant="ghost" onclick={() => (open = false)}>{tr('Cancel')}</Button>
      <Button variant="primary" disabled={!pageCount || (!native && !fits)} onclick={start}>
        {tr('Export {0} page{1}', pageCount, pageCount === 1 ? '' : 's')}
      </Button>
    {:else if phase === 'running'}
      <Button variant="secondary" onclick={cancel}>{tr('Cancel export')}</Button>
    {:else}
      <Button variant="ghost" onclick={() => (phase = 'setup')}>{tr('Export again')}</Button>
      <Button variant="primary" onclick={() => (open = false)}>{tr('Done')}</Button>
    {/if}
  {/snippet}
</Modal>

<style>
  .presets {
    display: flex;
    align-items: flex-end;
    gap: var(--space-3);
    padding-bottom: var(--space-4);
    margin-bottom: var(--space-4);
    border-bottom: 1px solid var(--color-border);
  }
  .save-preset {
    margin-left: auto;
    display: flex;
    gap: var(--space-2);
  }
  .save-preset input,
  .field input {
    height: 32px;
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg);
    font-size: var(--text-sm);
    color: var(--color-text);
    min-width: 0;
  }
  .save-preset input:focus,
  .field input:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-6);
  }
  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  h3 {
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  h3:first-child {
    margin-top: 0;
  }
  .row {
    display: flex;
    align-items: flex-end;
    gap: var(--space-3);
  }
  .chapters {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    max-height: 160px;
    overflow: auto;
  }
  .folder {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .folder-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .tokens {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .token {
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: var(--color-surface-2);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    cursor: pointer;
  }
  .token:hover {
    border-color: var(--color-accent);
  }
  .examples {
    list-style: none;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .examples li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .more {
    color: var(--color-text-muted);
  }
  .note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .warn {
    color: var(--color-warning);
  }
  .running,
  .summary {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4) 0;
    font-size: var(--text-sm);
  }
  .running p,
  .summary p {
    margin: 0;
  }
  progress {
    width: 100%;
    height: 8px;
    appearance: none;
    border: none;
    border-radius: var(--radius-full);
    background: var(--color-surface-2);
    overflow: hidden;
  }
  progress::-webkit-progress-bar {
    background: var(--color-surface-2);
  }
  progress::-webkit-progress-value {
    background: var(--color-accent);
    border-radius: var(--radius-full);
  }
  progress::-moz-progress-bar {
    background: var(--color-accent);
  }
  .failed {
    margin: 0;
    padding-left: var(--space-5);
    color: var(--color-danger);
    font-size: var(--text-xs);
  }
</style>
