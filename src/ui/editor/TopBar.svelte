<script lang="ts">
  import Download from '@lucide/svelte/icons/download';
  import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
  import Minus from '@lucide/svelte/icons/minus';
  import Moon from '@lucide/svelte/icons/moon';
  import Plus from '@lucide/svelte/icons/plus';
  import Redo2 from '@lucide/svelte/icons/redo-2';
  import Settings from '@lucide/svelte/icons/settings';
  import Sun from '@lucide/svelte/icons/sun';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import { renameProject } from '@core/commands';
  import { Button, IconButton, toasts, tooltip } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { PX_PER_MM_AT_100, getEditorContext } from '../stores/editor.svelte';
  import { router } from '../router.svelte';
  import { getSessionContext } from '../stores/session.svelte';
  import { theme } from '../theme/theme.svelte';
  import ProjectSettingsDialog from '../project/ProjectSettingsDialog.svelte';
  import { TOOLS } from './tools';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const session = getSessionContext();

  async function goHome() {
    await session.flush();
    router.go({ name: 'home' });
  }

  const isMac = navigator.platform.toLowerCase().includes('mac');
  const mod = isMac ? '⌘' : 'Ctrl+';

  let nameDraft = $state<string | null>(null);
  let settingsOpen = $state(false);
  const zoomPct = $derived(Math.round((editor.zoom / PX_PER_MM_AT_100) * 100));

  function commitName() {
    if (nameDraft !== null && nameDraft.trim() && nameDraft !== doc.project.name) {
      doc.run(renameProject, { name: nameDraft.trim() });
    }
    nameDraft = null;
  }

  function comingSoon(what: string, phase: string) {
    toasts.show(`${what} arrives in ${phase} of the roadmap.`);
  }
</script>

<header class="topbar">
  <div class="left">
    <button type="button" class="logo" aria-label="All comics" use:tooltip={'All comics'} onclick={goHome}>
      <svg viewBox="0 0 32 32" width="22" height="22">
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
    </button>
    <label class="visually-hidden" for="project-name">Project name</label>
    <input
      id="project-name"
      class="project-name"
      value={nameDraft ?? doc.project.name}
      oninput={(e) => (nameDraft = e.currentTarget.value)}
      onblur={commitName}
      onkeydown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          nameDraft = null;
          e.currentTarget.blur();
        }
      }}
      spellcheck="false"
    />
    <div class="divider"></div>
    <IconButton
      icon={Undo2}
      label={doc.undoLabel ? `Undo ${doc.undoLabel.toLowerCase()}` : 'Undo'}
      shortcut="{mod}Z"
      disabled={!doc.canUndo}
      onclick={() => doc.undo()}
    />
    <IconButton
      icon={Redo2}
      label={doc.redoLabel ? `Redo ${doc.redoLabel.toLowerCase()}` : 'Redo'}
      shortcut={isMac ? '⇧⌘Z' : 'Ctrl+Y'}
      disabled={!doc.canRedo}
      onclick={() => doc.redo()}
    />
  </div>

  <div class="tools" role="toolbar" aria-label="Tools">
    {#each TOOLS as tool (tool.id)}
      <IconButton
        icon={tool.icon}
        label={tool.comingIn ? `${tool.label} (coming in ${tool.comingIn})` : tool.label}
        shortcut={tool.key}
        active={editor.tool === tool.id}
        aria-disabled={tool.comingIn ? 'true' : undefined}
        class={tool.comingIn ? 'soon' : ''}
        onclick={() => (tool.comingIn ? comingSoon(tool.label, tool.comingIn) : (editor.tool = tool.id))}
      />
    {/each}
  </div>

  <div class="right">
    <IconButton
      icon={LayoutDashboard}
      label={editor.view === 'storyboard' ? 'Back to canvas' : 'Storyboard'}
      active={editor.view === 'storyboard'}
      onclick={() => {
        editor.view = editor.view === 'storyboard' ? 'canvas' : 'storyboard';
        if (editor.view === 'storyboard') editor.inspectorTab = 'page';
      }}
    />
    <div class="zoom" role="group" aria-label="Zoom" hidden={editor.view === 'storyboard'}>
      <IconButton
        icon={Minus}
        label="Zoom out"
        shortcut="{mod}−"
        size="sm"
        onclick={() => editor.zoomBy(1 / 1.25)}
      />
      <button
        type="button"
        class="zoom-value"
        use:tooltip={{ text: 'Fit page', shortcut: `${mod}0` }}
        onclick={() => editor.fit()}
      >
        {zoomPct}%
      </button>
      <IconButton
        icon={Plus}
        label="Zoom in"
        shortcut="{mod}+"
        size="sm"
        onclick={() => editor.zoomBy(1.25)}
      />
    </div>
    <IconButton
      icon={theme.current === 'dark' ? Sun : Moon}
      label={theme.current === 'dark' ? 'Light theme' : 'Dark theme'}
      onclick={() => theme.toggle()}
    />
    <IconButton icon={Settings} label="Project settings" onclick={() => (settingsOpen = true)} />
    <Button variant="primary" icon={Download} onclick={() => comingSoon('Export', 'Phase 7')}>Export</Button>
  </div>
</header>

<ProjectSettingsDialog bind:open={settingsOpen} />

<style>
  .topbar {
    position: relative;
    z-index: var(--z-topbar);
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: var(--space-6);
    height: var(--topbar-h);
    padding: 0 var(--space-5);
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .left,
  .right {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }
  .right {
    justify-content: flex-end;
    gap: var(--space-4);
  }
  .logo {
    display: grid;
    place-items: center;
    margin-right: var(--space-3);
    padding: var(--space-1);
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    cursor: pointer;
  }
  .logo:hover {
    background: var(--color-surface-2);
  }
  .project-name {
    min-width: 80px;
    max-width: 260px;
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: transparent;
    font-size: var(--text-lg);
    font-weight: var(--weight-semibold);
    text-overflow: ellipsis;
  }
  .project-name:hover {
    border-color: var(--color-border);
  }
  .project-name:focus {
    outline: none;
    border-color: var(--color-accent);
    background: var(--color-surface-2);
  }
  .divider {
    width: 1px;
    height: 20px;
    margin: 0 var(--space-3);
    background: var(--color-border);
  }
  .tools {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-1);
    border-radius: var(--radius-lg);
    background: var(--color-surface-2);
  }
  .tools :global(.soon) {
    opacity: 0.45;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .zoom[hidden] {
    display: none;
  }
  .zoom-value {
    min-width: 48px;
    height: var(--control-h-sm);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    color: var(--color-text-muted);
    cursor: pointer;
  }
  .zoom-value:hover {
    background: var(--color-surface-2);
    color: var(--color-text);
  }
</style>
