<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import X from '@lucide/svelte/icons/x';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Download from '@lucide/svelte/icons/download';
  import Shrink from '@lucide/svelte/icons/shrink';
  import FileImage from '@lucide/svelte/icons/file-image';
  import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
  import { assetUsage, imageTargetFill } from '@core/assets';
  import { removeAssets } from '@core/commands';
  import {
    similarAssets,
    weightLevel,
    weightSuggestions,
    type AssetWeight,
    type WeightSuggestion,
  } from '@core/metrics';
  import { orderedPageIds, type AssetId, type PageId } from '@core/model';
  import { PageRenderer, getExportFolders } from '@services/export';
  import {
    ExportEstimator,
    FingerprintCache,
    estimateExport,
    type EstimateRequest,
    type PageSamples,
  } from '@services/metrics';
  import {
    AssetService,
    getDatabase,
    persistenceStatus,
    requestPersistence,
    storageEstimate,
    type PersistenceStatus,
    type StorageEstimate,
  } from '@services/storage';
  import { Button, IconButton, tooltip } from '../components';
  import { formatBytes } from '../lib/format';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getSessionContext } from '../stores/session.svelte';
  import { storageFull } from '../stores/storageFull.svelte';
  import { getWeightContext } from '../stores/weight.svelte';
  import { saveCopy } from '../files/saveCopy';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const weights = getWeightContext();
  const manager = getAssetManager();
  const session = getSessionContext();
  const uid = $props.id();

  const w = $derived(weights.weight);
  const level = $derived(weightLevel(w?.total ?? 0));
  const pageNumber = $derived(new Map(orderedPageIds(doc.project).map((id, i) => [id, i + 1])));
  const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
  const share = (part: number, whole: number) => {
    const p = pct(part, whole);
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
  };

  // ---------- the split ----------
  const parts = $derived(
    w
      ? [
          { id: 'images', label: 'Images', bytes: w.images, color: 'var(--viz-1)' },
          { id: 'fonts', label: 'Fonts', bytes: w.fonts, color: 'var(--viz-2)' },
          { id: 'data', label: 'Pages and settings', bytes: w.json, color: 'var(--viz-3)' },
        ]
      : [],
  );
  const splitLabel = $derived(
    parts.map((p) => `${p.label} ${formatBytes(p.bytes)} (${share(p.bytes, w?.total ?? 0)})`).join(', '),
  );

  // ---------- chapters and pages ----------
  const maxChapter = $derived(Math.max(1, ...(w?.chapters.map((c) => c.total) ?? [])));
  const maxPage = $derived(Math.max(1, ...(w?.pages.map((p) => p.total) ?? [])));

  // ---------- images ----------
  const heaviest = $derived(w?.assets.filter((a) => !a.sameFileAs).slice(0, 10) ?? []);
  function usedOn(a: AssetWeight): string {
    if (!a.pageIds.length) return tr('Not used');
    const nums = a.pageIds.map((id) => pageNumber.get(id)).filter((n) => n !== undefined);
    const shown = nums.slice(0, 5).join(', ');
    return `${nums.length === 1 ? tr('Page') : tr('Pages')} ${shown}${nums.length > 5 ? ` ${tr('and {0} more', nums.length - 5)}` : ''}`;
  }
  const kind = (mime: string) =>
    mime.replace('image/', '').replace('jpeg', 'jpg').replace('svg+xml', 'svg').toUpperCase();

  // Look-alike images (perceptual fingerprints of each file, computed once per file).
  const fingerprints = new FingerprintCache((hash) => new AssetService(getDatabase()).getBlob(hash));
  let lookAlikes = $state.raw<AssetId[][]>([]);
  $effect(() => {
    const assets = w?.assets ?? [];
    let stale = false;
    void fingerprints.all(assets.filter((a) => !a.sameFileAs).map((a) => a.hash)).then((prints) => {
      if (!stale) lookAlikes = similarAssets(assets, prints);
    });
    return () => (stale = true);
  });

  // ---------- export estimates ----------
  const sampleRenderer = new PageRenderer({
    resolveUrl: (hash) => getAssetManager().imageUrl(hash),
    maxImageSize: 1024,
  });
  const estimator = new ExportEstimator(sampleRenderer);
  $effect(() => () => sampleRenderer.dispose());
  let samples = $state.raw<PageSamples[] | null>(null);
  let measuring = $state(false);
  let preset = $state.raw<(EstimateRequest & { label: string }) | null>(null);
  $effect(() => {
    const project = doc.project;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      measuring = true;
      try {
        const result = await estimator.sample(project, controller.signal);
        if (!controller.signal.aborted) samples = result;
      } catch {
        if (!controller.signal.aborted) samples = [];
      } finally {
        if (!controller.signal.aborted) measuring = false;
      }
    }, 600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });
  $effect(() => {
    void getExportFolders()
      .prefs(doc.project.id)
      .then((prefs) => {
        if (!prefs) return;
        const s = prefs.settings;
        const name = { png: 'PNG', jpeg: 'JPG', webp: 'WebP', pdf: 'PDF', cbz: 'CBZ' }[s.format];
        preset = {
          label: `${name} · ${s.dpi} DPI`,
          kind: s.format,
          dpi: s.dpi,
          bleed: s.includeBleed,
          quality: s.quality,
          pageImage: s.pageImage,
        };
      });
  });
  const ROWS: { label: string; kind: EstimateRequest['kind'] }[] = [
    { label: 'PNG pages', kind: 'png' },
    { label: 'JPG pages (90%)', kind: 'jpeg' },
    { label: 'PDF', kind: 'pdf' },
    { label: 'CBZ', kind: 'cbz' },
  ];
  const estimate = (request: EstimateRequest) =>
    w && samples ? `≈ ${formatBytes(estimateExport(doc.project, w, samples, request))}` : '…';

  // ---------- storage ----------
  let storage = $state.raw<StorageEstimate | null>(null);
  let persisted = $state<PersistenceStatus | null>(null);
  async function refreshStorage() {
    [storage, persisted] = await Promise.all([storageEstimate(), persistenceStatus()]);
  }
  $effect(() => {
    void w;
    void refreshStorage();
  });
  const used = $derived(storage && storage.quota ? storage.usage / storage.quota : 0);
  async function keepStorage() {
    persisted = await requestPersistence();
  }

  // ---------- no room left ----------
  const unsaved = $derived(session.saveError !== null);
  let saving = $state(false);
  async function saveFile() {
    saving = true;
    await saveCopy(doc.project);
    saving = false;
  }
  function close() {
    editor.weightOpen = false;
    if (!unsaved) storageFull.full = false;
  }

  // ---------- suggestions ----------
  const suggestions = $derived(w ? weightSuggestions(doc.project, w) : []);
  let busy = $state(false);
  async function apply(s: WeightSuggestion) {
    busy = true;
    try {
      if (s.kind === 'removeUnused') doc.run(removeAssets, { ids: s.assetIds });
      else if (s.kind === 'downscale') await manager.downscale(doc, s.assetIds, assetUsage(doc.project));
      else if (s.kind === 'toJpeg') await manager.convertToJpeg(doc, s.assetIds);
      else {
        for (const t of s.targets) {
          const fill = imageTargetFill(doc.project, t.pageId, t.target);
          if (fill?.type === 'image') await manager.bake(doc, t.pageId, t.target, fill.image.adjustments);
        }
      }
    } finally {
      busy = false;
    }
  }
  const plural = (n: number, word: string) => tx(`${n} ${word}${n === 1 ? '' : 's'}`);
  function describe(s: WeightSuggestion): { title: string; detail: string; action: string; icon: typeof X } {
    switch (s.kind) {
      case 'removeUnused':
        return {
          title: tr('Remove {0}', plural(s.assetIds.length, 'unused image')),
          detail: 'No page shows them. Undo brings them back.',
          action: 'Remove',
          icon: Trash2,
        };
      case 'downscale':
        return {
          title: tr('Downscale {0}', plural(s.assetIds.length, 'oversized image')),
          detail: `They have far more pixels than ${doc.project.settings.dpi} DPI print needs where they are used.`,
          action: 'Downscale',
          icon: Shrink,
        };
      case 'toJpeg':
        return {
          title: tr('Convert {0} to JPG', plural(s.assetIds.length, 'PNG')),
          detail:
            'They have no transparency, so JPG (92%) keeps them looking the same in a fraction of the space.',
          action: 'Convert',
          icon: FileImage,
        };
      case 'bake':
        return {
          title: tr('Bake {0}', plural(s.targets.length, 'heavy adjustment stack')),
          detail:
            'Applies the filters once, so pages draw and export faster. The originals stay in the library.',
          action: 'Bake',
          icon: WandSparkles,
        };
    }
  }
  const nameOf = (id: AssetId) => doc.project.assets[id]?.name ?? tr('Image');
  function openPage(id: PageId) {
    editor.openPage(id);
  }
</script>

<aside class="drawer" aria-label={tr('Comic weight')}>
  <header>
    <h2>{tr('Comic weight')}</h2>
    <IconButton icon={X} label={tr('Close comic weight')} size="sm" onclick={close} />
  </header>
  {#if storageFull.full}
    <div class="full" role="alert" data-testid="storage-full">
      <h3><TriangleAlert size={16} aria-hidden="true" /> {tr('There is no room left in this browser')}</h3>
      <p>
        {unsaved
          ? tr('Your latest changes are not saved yet. Save a copy as a file now, then make room.')
          : tr('The last files could not be stored. Make room and add them again.')}
      </p>
      <p>
        {tr(
          'To make room, use the suggestions below, delete old versions in History or comics you no longer need, or free space on the disk.',
        )}
      </p>
      <div class="actions">
        <Button variant="primary" size="sm" disabled={saving} icon={Download} onclick={saveFile}>
          {tr('Save a copy as .cbpm')}
        </Button>
        {#if unsaved}
          <Button size="sm" onclick={() => void session.flush()}>{tr('Try saving again')}</Button>
        {/if}
      </div>
    </div>
  {/if}

  {#if w}
    <div class="scroll">
      <section aria-labelledby="{uid}-total">
        <h3 id="{uid}-total" class="visually-hidden">{tr('Total')}</h3>
        <p class="hero" data-testid="weight-total">{formatBytes(w.total)}</p>
        {#if level !== 'light'}
          <p class="level" class:danger={level === 'very-heavy'}>
            <TriangleAlert size={14} aria-hidden="true" />
            {level === 'heavy'
              ? tr('Heavy: saving and backups get slow.')
              : tr('Very heavy: the browser may run out of space.')}
          </p>
        {/if}
        <div class="split" role="img" aria-label={tr('Size split: {0}', splitLabel)}>
          {#each parts as p (p.id)}
            {#if p.bytes > 0}
              <div
                class="block"
                style:flex-grow={p.bytes}
                style:background={p.color}
                use:tooltip={{
                  text: `${tx(p.label)}: ${formatBytes(p.bytes)} (${share(p.bytes, w.total)})`,
                  placement: 'top',
                }}
              >
                {#if pct(p.bytes, w.total) >= 14}<span>{share(p.bytes, w.total)}</span>{/if}
              </div>
            {/if}
          {/each}
        </div>
        <ul class="legend">
          {#each parts as p (p.id)}
            <li>
              <span class="swatch" style:background={p.color}></span>{p.label} <b>{formatBytes(p.bytes)}</b>
            </li>
          {/each}
        </ul>
      </section>

      <section aria-labelledby="{uid}-chapters">
        <h3 id="{uid}-chapters">{tr('By chapter')}</h3>
        <ul class="bars">
          {#each w.chapters as c, i (c.chapterId)}
            <li
              use:tooltip={{
                text: tr('{0} · {1} of the comic', plural(c.pages, 'page'), share(c.total, w.total)),
                placement: 'left',
              }}
            >
              <span class="name">{i + 1}. {c.title || tr('Untitled')}</span>
              <span class="track"><span class="bar" style:width="{pct(c.total, maxChapter)}%"></span></span>
              <span class="value">{formatBytes(c.total)}</span>
            </li>
          {/each}
        </ul>
      </section>

      <section aria-labelledby="{uid}-pages">
        <h3 id="{uid}-pages">{tr('By page')}</h3>
        <ul class="bars pages">
          {#each w.pages as p (p.pageId)}
            <li>
              <button
                type="button"
                class="row"
                onclick={() => openPage(p.pageId)}
                use:tooltip={{
                  text: tr('{0} of page data + {1} of images', formatBytes(p.json), formatBytes(p.images)),
                  placement: 'left',
                }}
              >
                <span class="name">{tr('Page {0}', pageNumber.get(p.pageId))}</span>
                <span class="track"><span class="bar" style:width="{pct(p.total, maxPage)}%"></span></span>
                <span class="value">{formatBytes(p.total)}</span>
              </button>
            </li>
          {/each}
        </ul>
      </section>

      <section aria-labelledby="{uid}-images">
        <h3 id="{uid}-images">{tr('Heaviest images')}</h3>
        {#if heaviest.length}
          <ul class="assets">
            {#each heaviest as a (a.id)}
              {@const url = manager.thumbnailUrl(a.hash)}
              <li>
                <span class="thumb">
                  {#if url}<img src={url} alt="" />{/if}
                </span>
                <span class="info">
                  <span class="asset-name">{a.name}</span>
                  <span class="meta">{a.width} × {a.height} · {kind(a.mime)} · {usedOn(a)}</span>
                </span>
                <span class="value">{formatBytes(a.bytes)}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="note">{tr('No images yet.')}</p>
        {/if}
        {#if w.unused.length}
          <p class="note">
            {tr(
              '{0} not used on any page ({1}).',
              plural(w.unused.length, 'image'),
              formatBytes(w.unusedBytes),
            )}
          </p>
        {/if}
        {#if lookAlikes.length}
          <h4>{tr('Look alike')}</h4>
          <ul class="groups" aria-label={tr('Images that look alike')}>
            {#each lookAlikes as group, gi (gi)}
              <li>{group.map(nameOf).join(' · ')}</li>
            {/each}
          </ul>
        {/if}
      </section>

      <section aria-labelledby="{uid}-export">
        <h3 id="{uid}-export">{tr('Export sizes')}</h3>
        <table class="estimates" aria-describedby="{uid}-export-note">
          <thead>
            <tr>
              <th scope="col">{tr('Format')}</th><th scope="col">{tr('150 DPI')}</th><th scope="col">
                {tr('300 DPI')}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{tr('.cbpm file')}</th>
              <td colspan="2">{estimate({ kind: 'cbpm', dpi: 0 })}</td>
            </tr>
            {#each ROWS as r (r.kind)}
              <tr>
                <th scope="row">{tx(r.label)}</th>
                <td>{estimate({ kind: r.kind, dpi: 150 })}</td>
                <td>{estimate({ kind: r.kind, dpi: 300 })}</td>
              </tr>
            {/each}
            {#if preset}
              <tr class="preset">
                <th scope="row">{tr('Your export settings ({0})', tx(preset.label))}</th>
                <td colspan="2">{estimate(preset)}</td>
              </tr>
            {/if}
          </tbody>
        </table>
        <p class="note" id="{uid}-export-note">
          {measuring
            ? tr('Measuring sample pages…')
            : tr('Estimated from a few sample pages rendered small.')}
        </p>
      </section>

      <section aria-labelledby="{uid}-storage">
        <h3 id="{uid}-storage">{tr('Browser storage')}</h3>
        {#if storage && storage.quota}
          <div
            class="meter"
            class:warn={used >= 0.8}
            class:danger={used >= 0.95}
            role="meter"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(used * 100)}
            aria-label={tr('Browser storage used')}
          >
            <span style:width="{Math.max(used * 100, 0.5)}%"></span>
          </div>
          <p class="note">
            {tr(
              '{0} of {1} used by this app ({2}), for every comic and its images.',
              formatBytes(storage.usage),
              formatBytes(storage.quota),
              share(storage.usage, storage.quota),
            )}
          </p>
        {:else}
          <p class="note">{tr('This browser does not report its storage.')}</p>
        {/if}
        {#if persisted === 'persistent'}
          <p class="note">{tr('The browser keeps this storage even when the disk runs low.')}</p>
        {:else if persisted === 'best-effort'}
          <p class="note">
            {tr(
              'The browser may clear this storage when the disk runs low. Keep files on disk with File > Link to a folder, or ask the browser to keep it.',
            )}
          </p>
          <Button size="sm" onclick={keepStorage}>{tr('Ask to keep storage')}</Button>
        {/if}
      </section>

      <section aria-labelledby="{uid}-tips">
        <h3 id="{uid}-tips">{tr('Make it lighter')}</h3>
        {#if suggestions.length}
          <ul class="tips">
            {#each suggestions as s (s.kind)}
              {@const d = describe(s)}
              <li>
                <d.icon size={16} aria-hidden="true" />
                <div>
                  <p class="tip-title">{d.title}</p>
                  <p class="note">{tx(d.detail)}</p>
                  <p class="saves">
                    {s.saves > 0 ? tr('Saves ≈ {0}', formatBytes(s.saves)) : tr('Faster drawing and export')}
                  </p>
                </div>
                <Button size="sm" disabled={busy} onclick={() => void apply(s)}>{tx(d.action)}</Button>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="note">{tr('Nothing to trim: every image is used and sized for print.')}</p>
        {/if}
      </section>
    </div>
  {/if}
</aside>

<style>
  .drawer {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 5;
    display: flex;
    flex-direction: column;
    width: min(400px, 100%);
    background: var(--color-surface);
    border-left: 1px solid var(--color-border);
    box-shadow: var(--shadow-lg);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-5) var(--space-5) var(--space-3);
  }
  h2 {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: var(--weight-semibold);
  }
  .scroll {
    flex: 1;
    overflow: auto;
    padding: 0 var(--space-5) var(--space-6);
  }
  section {
    padding: var(--space-4) 0;
    border-bottom: 1px solid var(--color-border);
  }
  section:last-child {
    border-bottom: none;
  }
  h3 {
    margin: 0 0 var(--space-3);
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  h4 {
    margin: var(--space-4) 0 var(--space-2);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
  }
  .note {
    margin: var(--space-2) 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .hero {
    margin: 0;
    font-size: 48px;
    line-height: 1.1;
    font-weight: var(--weight-semibold);
  }
  .level {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    color: var(--color-text);
  }
  .level :global(svg) {
    color: var(--color-warning);
  }
  .level.danger :global(svg) {
    color: var(--color-danger);
  }

  /* Tall segmented bar: 28px, 4px corners, 2px surface gaps. */
  .split {
    display: flex;
    gap: 2px;
    height: 28px;
    margin-top: var(--space-4);
  }
  .block {
    flex-basis: 0;
    min-width: 3px;
    display: flex;
    align-items: center;
    padding: 0 var(--space-3);
    border-radius: var(--radius-sm);
    color: #ffffff;
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    white-space: nowrap;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    margin: var(--space-3) 0 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .legend b {
    color: var(--color-text);
    font-weight: var(--weight-medium);
  }
  .swatch {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }

  /* Meter-list rows: name, bar (one hue, 8px, rounded data end), figure. */
  .bars {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .bars.pages {
    max-height: 260px;
    overflow: auto;
  }
  .bars > li:not(:has(.row)),
  .row {
    display: grid;
    grid-template-columns: minmax(0, 7.5rem) 1fr 5rem;
    align-items: center;
    gap: var(--space-3);
    min-height: 22px;
    font-size: var(--text-sm);
  }
  .row {
    width: 100%;
    padding: 0 var(--space-2);
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: inherit;
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
  }
  .row:hover {
    background: var(--color-surface-2);
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .track {
    display: block;
    height: 8px;
  }
  .bar {
    display: block;
    height: 100%;
    min-width: 2px;
    border-radius: 0 4px 4px 0;
    background: var(--viz-bar);
  }
  .value {
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--color-text-muted);
  }

  .assets {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .assets li {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
  }
  .thumb {
    width: 40px;
    height: 40px;
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    overflow: hidden;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .info {
    display: grid;
    min-width: 0;
  }
  .asset-name,
  .meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .groups {
    margin: 0;
    padding-left: var(--space-5);
    font-size: var(--text-sm);
  }

  .estimates {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  .estimates th,
  .estimates td {
    padding: var(--space-2) var(--space-2);
    border-bottom: 1px solid var(--viz-grid);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .estimates th[scope='row'],
  .estimates thead th:first-child {
    text-align: left;
    font-weight: var(--weight-regular);
  }
  .estimates thead th {
    color: var(--color-text-muted);
    font-weight: var(--weight-medium);
  }
  .estimates .preset th,
  .estimates .preset td {
    font-weight: var(--weight-medium);
  }

  .full {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-5);
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface-2);
    font-size: var(--text-sm);
    line-height: 1.45;
  }
  .full h3 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-danger);
    font-size: var(--text-md);
  }
  .full p {
    margin: 0;
  }
  .full .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .meter {
    height: 8px;
    border-radius: var(--radius-full);
    background: var(--viz-track);
    overflow: hidden;
  }
  .meter span {
    display: block;
    height: 100%;
    border-radius: var(--radius-full);
    background: var(--viz-bar);
  }
  .meter.warn span {
    background: var(--color-warning);
  }
  .meter.danger span {
    background: var(--color-danger);
  }

  .tips {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tips li {
    display: grid;
    grid-template-columns: 16px 1fr auto;
    align-items: start;
    gap: var(--space-3);
  }
  .tips li > :global(svg) {
    margin-top: 2px;
    color: var(--color-text-muted);
  }
  .tip-title {
    margin: 0;
    font-size: var(--text-md);
    font-weight: var(--weight-medium);
  }
  .tips .note {
    margin: var(--space-1) 0;
  }
  .saves {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text);
  }
</style>
