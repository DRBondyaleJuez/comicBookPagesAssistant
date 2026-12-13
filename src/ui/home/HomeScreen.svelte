<script module lang="ts">
  /** How long a deleted comic can be brought back. */
  const UNDO_MS = 10_000;
  let undoableUntil = 0;
</script>

<script lang="ts">
  import Bot from '@lucide/svelte/icons/bot';
  import { agentLink } from '../agent/agentLink.svelte';
  import { tr } from '@ui/i18n';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Moon from '@lucide/svelte/icons/moon';
  import Plus from '@lucide/svelte/icons/plus';
  import Search from '@lucide/svelte/icons/search';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import { createSampleComic } from '@core/sample';
  import { tour } from '../tour/tourState.svelte';
  import Sun from '@lucide/svelte/icons/sun';
  import type { Project } from '@core/model';
  import {
    cleanUpFiles,
    getDatabase,
    requestPersistence,
    type ProjectRepository,
    type ProjectSummary,
  } from '@services/storage';
  import { storageFull } from '../stores/storageFull.svelte';
  import { Button, IconButton, Modal, Select, toasts } from '../components';
  import { router } from '../router.svelte';
  import Settings from '@lucide/svelte/icons/settings';
  import Info from '@lucide/svelte/icons/info';
  import { about } from '../about/about.svelte';
  import { appSettings } from '../settings/settingsState.svelte';
  import { theme } from '../theme/theme.svelte';
  import { saveCopy } from '../files/saveCopy';
  import NewProjectWizard from './NewProjectWizard.svelte';
  import { isCbpmFile } from '@services/files';
  import { openCbpmFile, pickCbpmFile } from '../files/open';
  import ProjectCard from './ProjectCard.svelte';

  let { repo }: { repo: ProjectRepository } = $props();

  // Performance testing: window.cbpmPerf.generate({ pages, images }) builds a big project.
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('perf')) {
    (window as unknown as { cbpmPerf?: unknown }).cbpmPerf = {
      generate: async (options?: import('../perf/generate').PerfProjectOptions) => {
        const { generatePerfProject } = await import('../perf/generate');
        return generatePerfProject(repo, options);
      },
    };
  }

  type Sort = 'recent' | 'name' | 'size';

  let projects = $state<ProjectSummary[] | null>(null);
  let query = $state('');
  let sort = $state<Sort>('recent');
  let wizardOpen = $state(false);
  let confirmDelete = $state<ProjectSummary | null>(null);

  const visible = $derived.by(() => {
    if (!projects) return [];
    const q = query.trim().toLowerCase();
    const list = q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : [...projects];
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'size') list.sort((a, b) => b.bytes - a.bytes);
    else list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return list;
  });

  async function refresh() {
    projects = await repo.list();
  }
  void refresh();

  // Files that nothing uses any more are deleted from here, where no comic is open,
  // but not while a deleted comic can still be brought back.
  const cleanUp = () => void cleanUpFiles(getDatabase()).catch(() => {});
  let cleanUpTimer = setTimeout(cleanUp, Math.max(3000, undoableUntil - Date.now()));
  $effect(() => () => clearTimeout(cleanUpTimer));

  $effect(() => {
    if (!storageFull.full) return;
    storageFull.full = false;
    toasts.show('There is no room left in this browser. Delete comics you no longer need to make some.', {
      kind: 'error',
      timeoutMs: 10_000,
    });
  });

  async function create(project: Project) {
    await repo.save(project);
    void requestPersistence();
    router.go({ name: 'project', id: project.id });
  }

  /** Creates a fresh copy of the sample comic and opens it, with the tour when asked. */
  async function openSample(withTour: boolean) {
    tour.pending = withTour;
    await create(createSampleComic());
  }

  let opening = $state(false);
  async function openFile(file: File | null) {
    if (!file || opening) return;
    opening = true;
    try {
      const project = await openCbpmFile(file, repo);
      if (!project) return;
      void requestPersistence();
      toasts.show(`Opened “${project.name}”`, { kind: 'success' });
      router.go({ name: 'project', id: project.id });
    } finally {
      opening = false;
    }
  }

  let fileDrag = $state(0);
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  function ondragover(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }
  function ondrop(e: DragEvent) {
    fileDrag = 0;
    if (!hasFiles(e)) return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files ?? []);
    const file = files.find(isCbpmFile);
    if (file) void openFile(file);
    else if (files[0]) toasts.show(`${files[0].name} is not a .cbpm file.`, { kind: 'error' });
  }

  async function rename(summary: ProjectSummary, name: string) {
    await repo.rename(summary.id, name);
    await refresh();
  }

  async function duplicate(summary: ProjectSummary) {
    const copy = await repo.duplicate(summary.id);
    await refresh();
    if (copy) toasts.show(`Created “${copy.name}”`, { kind: 'success' });
  }

  async function exportCopy(summary: ProjectSummary) {
    const loaded = await repo.load(summary.id);
    // Changes a crash left unsaved are the newest ones.
    if (loaded) await saveCopy(loaded.pending?.project ?? loaded.project);
  }

  async function remove(summary: ProjectSummary) {
    confirmDelete = null;
    clearTimeout(cleanUpTimer);
    const deleted = await repo.delete(summary.id);
    undoableUntil = Date.now() + UNDO_MS + 1000;
    cleanUpTimer = setTimeout(cleanUp, UNDO_MS + 1000);
    await refresh();
    if (!deleted) return;
    toasts.show(`Deleted “${summary.name}”`, {
      timeoutMs: UNDO_MS,
      action: {
        label: 'Undo',
        run: async () => {
          await repo.restore(deleted);
          await refresh();
        },
      },
    });
  }
</script>

<svelte:window
  {ondragover}
  {ondrop}
  ondragenter={(e) => hasFiles(e) && fileDrag++}
  ondragleave={(e) => hasFiles(e) && (fileDrag = Math.max(0, fileDrag - 1))}
/>

<div class="home">
  {#if fileDrag > 0}
    <div class="drop-hint" aria-hidden="true"><span>{tr('Drop a .cbpm file to open it')}</span></div>
  {/if}
  <header>
    <div class="brand">
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
        <rect
          x="2.5"
          y="2.5"
          width="27"
          height="27"
          rx="6"
          fill="var(--color-paper)"
          stroke="var(--color-border-strong)"
        />
        <g fill="var(--color-ink)">
          <rect x="5" y="5" width="13" height="10" rx="1" /><rect x="20" y="5" width="7" height="10" rx="1" />
          <rect x="5" y="17" width="7" height="10" rx="1" /><rect
            x="14"
            y="17"
            width="13"
            height="10"
            rx="1"
          />
        </g>
      </svg>
      <span>{tr('Comic Book Panel Manager')}</span>
    </div>
    <IconButton
      icon={Bot}
      label={agentLink.status === 'connected' ? tr('AI agent') : tr('Connect AI agent')}
      active={agentLink.status === 'connected'}
      onclick={() => (agentLink.dialogOpen = true)}
    />
    <IconButton icon={Settings} label={tr('App settings')} onclick={() => (appSettings.open = true)} />
    <IconButton icon={Info} label={tr('About')} onclick={() => (about.open = true)} />
    <IconButton
      icon={theme.current === 'light' ? Moon : Sun}
      label={theme.current === 'light' ? tr('Dark theme') : tr('Light theme')}
      onclick={() => theme.toggle()}
    />
  </header>

  <main>
    <div class="title-row">
      <h1>{tr('Your comics')}</h1>
      <div class="actions">
        <Button
          variant="secondary"
          size="lg"
          icon={FolderOpen}
          disabled={opening}
          onclick={async () => openFile(await pickCbpmFile())}
        >
          {tr('Open file…')}
        </Button>
        <Button variant="secondary" size="lg" icon={Sparkles} onclick={() => void openSample(!tour.done)}>
          {tr('Sample comic')}
        </Button>
        <Button variant="primary" size="lg" icon={Plus} onclick={() => (wizardOpen = true)}>
          {tr('New comic')}
        </Button>
      </div>
    </div>

    {#if projects && projects.length > 0}
      <div class="toolbar">
        <label class="search">
          <Search size={15} aria-hidden="true" />
          <span class="visually-hidden">{tr('Search projects')}</span>
          <input type="search" placeholder={tr('Search')} bind:value={query} />
        </label>
        <Select
          label={tr('Sort by')}
          hideLabel
          width="170px"
          bind:value={sort}
          options={[
            { value: 'recent', label: tr('Recently edited') },
            { value: 'name', label: tr('Name') },
            { value: 'size', label: tr('Size') },
          ]}
        />
      </div>
      <div class="grid">
        {#each visible as summary (summary.id)}
          <ProjectCard
            {summary}
            onopen={() => router.go({ name: 'project', id: summary.id })}
            onrename={(name) => void rename(summary, name)}
            onduplicate={() => void duplicate(summary)}
            onexport={() => void exportCopy(summary)}
            ondelete={() => (confirmDelete = summary)}
          />
        {:else}
          <p class="none">{tr('No projects match “{0}”.', query)}</p>
        {/each}
      </div>
    {:else if projects}
      <section class="empty">
        <svg viewBox="0 0 220 150" width="220" height="150" aria-hidden="true">
          <rect
            x="30"
            y="18"
            width="92"
            height="124"
            rx="4"
            fill="var(--color-surface-3)"
            transform="rotate(-6 76 80)"
          />
          <rect
            x="70"
            y="10"
            width="96"
            height="128"
            rx="4"
            fill="var(--color-paper)"
            stroke="var(--color-border-strong)"
          />
          <g fill="none" stroke="var(--color-ink)" stroke-width="2.5">
            <rect x="80" y="20" width="76" height="40" /><rect x="80" y="66" width="34" height="62" /><rect
              x="120"
              y="66"
              width="36"
              height="62"
            />
          </g>
          <path
            d="M150 86c18 0 30 8 30 18s-12 18-30 18c-4 0-8 0-11-1l-12 8 3-11c-6-4-10-9-10-14 0-10 12-18 30-18z"
            fill="var(--color-paper)"
            stroke="var(--color-accent)"
            stroke-width="2.5"
          />
          <g fill="var(--color-accent)">
            <circle cx="140" cy="104" r="2.5" /><circle cx="150" cy="104" r="2.5" /><circle
              cx="160"
              cy="104"
              r="2.5"
            />
          </g>
        </svg>
        <h2>{tr('Start your first comic')}</h2>
        <p>{tr('Set the page size once, then lay out panels, art and lettering page by page.')}</p>
        <Button variant="primary" size="lg" icon={Plus} onclick={() => (wizardOpen = true)}>
          {tr('New comic')}
        </Button>
        <p class="tour-offer">
          {tr('New here?')}
          <button type="button" class="link" onclick={() => void openSample(true)}>
            {tr('Explore the sample comic with a one-minute tour')}
          </button>
        </p>
      </section>
    {/if}
  </main>
</div>

<NewProjectWizard bind:open={wizardOpen} oncreate={create} />

<Modal
  open={confirmDelete !== null}
  title={tr('Delete comic?')}
  width="420px"
  onclose={() => (confirmDelete = null)}
>
  <p>
    {tr('“{0}” and all its pages will be deleted. You can undo this for a few seconds.', confirmDelete?.name)}
  </p>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (confirmDelete = null)}>{tr('Cancel')}</Button>
    <Button variant="danger" onclick={() => confirmDelete && void remove(confirmDelete)}>
      {tr('Delete')}
    </Button>
  {/snippet}
</Modal>

<style>
  .home {
    height: 100%;
    overflow: auto;
    background:
      radial-gradient(1200px 500px at 10% -10%, var(--color-accent-soft), transparent 60%), var(--color-bg);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 60px;
    padding: 0 var(--space-9);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    font-weight: var(--weight-semibold);
  }
  main {
    max-width: 1240px;
    margin: 0 auto;
    padding: var(--space-8) var(--space-9) var(--space-10);
  }
  .actions {
    display: flex;
    gap: var(--space-4);
  }
  .drop-hint {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    border: 3px dashed var(--color-accent);
    background: var(--color-overlay);
    pointer-events: none;
  }
  .drop-hint span {
    padding: var(--space-4) var(--space-6);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: var(--text-md);
    box-shadow: var(--shadow-lg);
  }
  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-8);
  }
  h1 {
    font-size: 30px;
    font-weight: var(--weight-bold);
    letter-spacing: -0.01em;
  }
  .toolbar {
    display: flex;
    gap: var(--space-4);
    margin-bottom: var(--space-7);
  }
  .search {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 280px;
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text-subtle);
  }
  .search:focus-within {
    border-color: var(--color-accent);
  }
  .search input {
    flex: 1;
    border: 0;
    background: transparent;
    outline: none;
    color: var(--color-text);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: var(--space-7);
  }
  .none {
    color: var(--color-text-muted);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
    margin-top: var(--space-10);
    padding: var(--space-10);
    border: 1px dashed var(--color-border-strong);
    border-radius: var(--radius-xl);
    text-align: center;
  }
  .empty h2 {
    font-size: var(--text-2xl);
  }
  .empty p {
    max-width: 420px;
    color: var(--color-text-muted);
  }
  .tour-offer {
    font-size: var(--text-sm);
  }
  .link {
    padding: 0;
    border: none;
    background: none;
    color: var(--color-accent);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
</style>
