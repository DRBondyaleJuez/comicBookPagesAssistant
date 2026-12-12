<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Bot from '@lucide/svelte/icons/bot';
  import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
  import Download from '@lucide/svelte/icons/download';
  import FileStack from '@lucide/svelte/icons/file-stack';
  import FileDown from '@lucide/svelte/icons/file-down';
  import FileUp from '@lucide/svelte/icons/file-up';
  import FolderSync from '@lucide/svelte/icons/folder-sync';
  import Eye from '@lucide/svelte/icons/eye';
  import Maximize from '@lucide/svelte/icons/maximize';
  import MoveHorizontal from '@lucide/svelte/icons/move-horizontal';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
  import Minus from '@lucide/svelte/icons/minus';
  import Moon from '@lucide/svelte/icons/moon';
  import Plus from '@lucide/svelte/icons/plus';
  import Redo2 from '@lucide/svelte/icons/redo-2';
  import Settings from '@lucide/svelte/icons/settings';
  import BookText from '@lucide/svelte/icons/book-text';
  import SquareTerminal from '@lucide/svelte/icons/square-terminal';
  import Sun from '@lucide/svelte/icons/sun';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import { clearGuides, renameProject } from '@core/commands';
  import { BALLOON_KINDS, balloonKindLabel } from '@core/balloons';
  import { Button, ContextMenu, IconButton, toasts, tooltip, type MenuItem } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { PX_PER_MM_AT_100, getEditorContext } from '../stores/editor.svelte';
  import { router } from '../router.svelte';
  import { getSessionContext } from '../stores/session.svelte';
  import { appSettings } from '../settings/settingsState.svelte';
  import { theme } from '../theme/theme.svelte';
  import { agentLink } from '../agent/agentLink.svelte';
  import { assistantLink } from '../assistant/assistantLink.svelte';
  import ProjectSettingsDialog from '../project/ProjectSettingsDialog.svelte';
  import FindReplaceDialog from '../lettering/FindReplaceDialog.svelte';
  import ExportDialog from '../export/ExportDialog.svelte';
  import PageSpecDialog from '../spec/PageSpecDialog.svelte';
  import ScriptImportDialog from '../lettering/ScriptImportDialog.svelte';
  import ImportFileDialog from '../files/ImportFileDialog.svelte';
  import { openCbpmForImport, pickCbpmFile } from '../files/open';
  import { folderLinkSupported } from '@services/files';
  import { SHAPE_KINDS, TOOLS } from './tools';
  import LayoutTemplate from '@lucide/svelte/icons/layout-template';
  import Images from '@lucide/svelte/icons/images';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import History from '@lucide/svelte/icons/history';
  import CircleHelp from '@lucide/svelte/icons/circle-help';
  import Command from '@lucide/svelte/icons/command';
  import Keyboard from '@lucide/svelte/icons/keyboard';
  import Signpost from '@lucide/svelte/icons/signpost';
  import { keymap } from '../stores/keymap.svelte';
  import { tour } from '../tour/tourState.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const session = getSessionContext();

  async function goHome() {
    await session.flush();
    router.go({ name: 'home' });
  }

  let nameDraft = $state<string | null>(null);
  const zoomPct = $derived(Math.round((editor.zoom / PX_PER_MM_AT_100) * 100));

  function commitName() {
    if (nameDraft !== null && nameDraft.trim() && nameDraft !== doc.project.name) {
      doc.run(renameProject, { name: nameDraft.trim() });
    }
    nameDraft = null;
  }

  let fileMenu = $state({ open: false, x: 0, y: 0 });
  const fileItems = $derived.by((): MenuItem[] => {
    const link = session.linkStatus;
    const items: MenuItem[] = [
      {
        label: 'Import pages from a file…',
        icon: FileUp,
        run: async () => {
          const file = await pickCbpmFile();
          if (file) await openCbpmForImport(file, editor);
        },
      },
      {
        label: 'Save a copy as .cbpm…',
        icon: FileDown,
        run: () => {
          editor.exportNative = true;
          editor.exportOpen = true;
        },
      },
      {
        label: 'Save version…',
        icon: History,
        shortcut: keymap.label('file.saveVersion'),
        run: () => {
          editor.inspectorTab = 'history';
          editor.saveVersionRequest++;
        },
      },
      { kind: 'separator' },
    ];
    if (link.state === 'off' && !folderLinkSupported()) {
      items.push({
        label: 'Link to a folder (Chrome and Edge only)',
        icon: FolderSync,
        disabled: true,
        run: () => {},
      });
    } else if (link.state === 'off') {
      items.push({
        label: 'Link to a folder…',
        icon: FolderSync,
        run: () =>
          void session.link.link().then(
            (ok) =>
              ok &&
              toasts.show(
                `Autosave now also writes ${session.linkStatus.file} to ${session.linkStatus.folder}`,
              ),
            (err: unknown) =>
              toasts.show(err instanceof Error ? err.message : 'Could not link that folder', {
                kind: 'error',
              }),
          ),
      });
    } else {
      items.push({ kind: 'label', label: `Linked to ${link.folder}` });
      if (link.state === 'paused') {
        items.push({
          label: 'Allow saving to the folder',
          icon: FolderSync,
          run: () => void session.link.resume(),
        });
      } else {
        items.push({
          label: 'Write the file now',
          icon: FolderSync,
          run: () => void session.link.writeNow(),
        });
      }
      items.push({ label: 'Unlink folder', run: () => void session.link.unlink() });
    }
    items.push(
      { kind: 'separator' },
      { label: 'App settings…', icon: Settings, run: () => (appSettings.open = true) },
    );
    return items;
  });
  let helpMenu = $state({ open: false, x: 0, y: 0 });
  const helpItems = $derived.by((): MenuItem[] => [
    {
      label: 'Command palette',
      icon: Command,
      shortcut: keymap.label('palette.open'),
      run: () => (editor.paletteOpen = true),
    },
    {
      label: 'Keyboard shortcuts',
      icon: Keyboard,
      shortcut: keymap.label('help.shortcuts'),
      run: () => (editor.shortcutsOpen = true),
    },
    {
      label: 'Automation console',
      icon: SquareTerminal,
      shortcut: keymap.label('console.toggle'),
      checked: editor.consoleOpen,
      run: () => (editor.consoleOpen = !editor.consoleOpen),
    },
    {
      label: 'Take the tour',
      icon: Signpost,
      disabled: editor.view !== 'canvas',
      run: () => tour.start(),
    },
  ]);
  let viewMenu = $state({ open: false, x: 0, y: 0 });
  let letteringMenu = $state({ open: false, x: 0, y: 0 });
  let shapeMenu = $state({ open: false, x: 0, y: 0 });
  const shapeItems = $derived<MenuItem[]>(
    SHAPE_KINDS.map((k) => ({
      label: k.label,
      shortcut: keymap.label(`shape.${k.kind}`),
      checked: editor.tool === 'shape' && editor.shapeKind === k.kind,
      run: () => {
        editor.shapeKind = k.kind;
        editor.tool = 'shape';
      },
    })),
  );
  let balloonMenu = $state({ open: false, x: 0, y: 0 });
  const balloonItems = $derived<MenuItem[]>(
    BALLOON_KINDS.map((k) => ({
      label: k.label,
      checked: editor.tool === 'balloon' && editor.balloonKind === k.kind,
      run: () => {
        editor.balloonKind = k.kind;
        editor.tool = 'balloon';
      },
    })),
  );
  const shapeLabel = $derived(SHAPE_KINDS.find((k) => k.kind === editor.shapeKind)?.label ?? 'Shapes');

  function overlayItem(
    label: string,
    key: 'trim' | 'bleed' | 'liveArea' | 'safeArea' | 'grid' | 'centerLines' | 'guides' | 'readingOrder',
  ): MenuItem {
    return {
      label,
      checked: editor.overlays[key],
      run: () => {
        editor.overlays[key] = !editor.overlays[key];
        editor.persistLayout();
      },
    };
  }

  function snapItem(label: string, key: 'enabled' | 'guides' | 'grid' | 'page' | 'elements'): MenuItem {
    return {
      label,
      checked: editor.snap[key],
      disabled: key !== 'enabled' && !editor.snap.enabled,
      run: () => {
        editor.snap[key] = !editor.snap[key];
        editor.persistLayout();
      },
    };
  }

  const letteringItems = $derived.by((): MenuItem[] => [
    { label: 'Find and replace…', shortcut: keymap.label('find.open'), run: () => (editor.findOpen = true) },
    { label: 'Import script…', run: () => (editor.scriptOpen = true) },
    { label: 'Paste page spec…', run: () => (editor.specOpen = true) },
    { kind: 'separator' },
    overlayItem('Reading order numbers', 'readingOrder'),
  ]);

  const viewItems = $derived.by((): MenuItem[] => {
    const pageId = editor.currentPageId;
    const page = pageId ? doc.project.pages[pageId] : undefined;
    const pageGuides = page ? page.guides.vertical.length + page.guides.horizontal.length : 0;
    const projectGuides = doc.project.guides.vertical.length + doc.project.guides.horizontal.length;
    return [
      { kind: 'label', label: 'Zoom' },
      {
        label: 'Fit page',
        icon: Maximize,
        shortcut: keymap.label('view.fit'),
        checked: editor.zoomMode === 'fit',
        run: () => editor.fit(),
      },
      {
        label: 'Fit width',
        icon: MoveHorizontal,
        shortcut: keymap.label('view.fitWidth'),
        checked: editor.zoomMode === 'fitWidth',
        run: () => editor.fitToWidth(),
      },
      {
        label: '100% (actual size)',
        shortcut: keymap.label('view.actualSize'),
        run: () => editor.zoomToPercent(1),
      },
      { label: '200%', run: () => editor.zoomToPercent(2) },
      { kind: 'separator' },
      { kind: 'label', label: 'Pages' },
      {
        label: 'Spread view (facing pages)',
        shortcut: keymap.label('view.spread'),
        checked: editor.spread,
        run: () => {
          editor.spread = !editor.spread;
          editor.persistLayout();
        },
      },
      {
        label: 'Onion skin: previous page',
        shortcut: keymap.label('view.onion'),
        checked: editor.onionSkin === 'previous',
        run: () => {
          editor.onionSkin = editor.onionSkin === 'previous' ? 'off' : 'previous';
          editor.persistLayout();
        },
      },
      {
        label: 'Onion skin: next page',
        checked: editor.onionSkin === 'next',
        run: () => {
          editor.onionSkin = editor.onionSkin === 'next' ? 'off' : 'next';
          editor.persistLayout();
        },
      },
      {
        label: 'Chapter overview',
        shortcut: keymap.label('view.overview'),
        run: () => (editor.overviewOpen = true),
      },
      { label: 'Reader mode', shortcut: keymap.label('view.reader'), run: () => (editor.readerOpen = true) },
      { kind: 'separator' },
      { kind: 'label', label: 'Show' },
      {
        label: 'Rulers',
        checked: editor.rulers,
        run: () => {
          editor.rulers = !editor.rulers;
          editor.persistLayout();
        },
      },
      overlayItem('Trim line', 'trim'),
      overlayItem('Bleed area', 'bleed'),
      overlayItem('Live area (padding)', 'liveArea'),
      overlayItem('Safe area', 'safeArea'),
      overlayItem('Grid', 'grid'),
      overlayItem('Reading order', 'readingOrder'),
      overlayItem('Center lines', 'centerLines'),
      overlayItem('Guides', 'guides'),
      {
        label: 'Layout nodes',
        shortcut: keymap.label('view.nodes'),
        checked: editor.showNodes,
        run: () => editor.toggleNodes(),
      },
      { kind: 'separator' },
      { kind: 'label', label: 'Snapping (hold Ctrl to bypass)' },
      snapItem('Snap while dragging', 'enabled'),
      snapItem('To guides', 'guides'),
      snapItem('To grid', 'grid'),
      snapItem('To page and live area', 'page'),
      snapItem('To other elements', 'elements'),
      { kind: 'separator' },
      { kind: 'label', label: 'Grid spacing' },
      ...[5, 10, 20].map((mm): MenuItem => ({
        label: `${mm} mm`,
        checked: editor.overlays.gridSpacing === mm,
        run: () => {
          editor.overlays.gridSpacing = mm;
          editor.overlays.grid = true;
          editor.persistLayout();
        },
      })),
      { kind: 'separator' },
      { kind: 'label', label: 'New guides go on' },
      {
        label: 'This page only',
        checked: editor.guideScope === 'page',
        run: () => {
          editor.guideScope = 'page';
          editor.persistLayout();
        },
      },
      {
        label: 'Every page',
        checked: editor.guideScope === 'project',
        run: () => {
          editor.guideScope = 'project';
          editor.persistLayout();
        },
      },
      {
        label: `Clear page guides (${pageGuides})`,
        icon: Trash2,
        disabled: !pageGuides,
        run: () => pageId && doc.run(clearGuides, { scope: 'page', pageId }),
      },
      {
        label: `Clear guides on every page (${projectGuides})`,
        icon: Trash2,
        disabled: !projectGuides,
        run: () => doc.run(clearGuides, { scope: 'project' }),
      },
    ];
  });

  function comingSoon(what: string, phase: string) {
    toasts.show(`${what} arrives in ${phase} of the roadmap.`);
  }
</script>

<header class="topbar">
  <div class="left">
    <button
      type="button"
      class="logo"
      aria-label={tr('All comics')}
      use:tooltip={tr('All comics')}
      onclick={goHome}
    >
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
    <label class="visually-hidden" for="project-name">{tr('Project name')}</label>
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
    <IconButton
      icon={FileStack}
      label={tr('File')}
      active={fileMenu.open}
      onclick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        fileMenu = { open: true, x: r.left, y: r.bottom + 6 };
      }}
    />
    <div class="divider"></div>
    <IconButton
      icon={Undo2}
      label={doc.undoLabel ? tr('Undo {0}', tx(doc.undoLabel).toLowerCase()) : tr('Undo')}
      shortcut={keymap.label('edit.undo')}
      disabled={!doc.canUndo}
      onclick={() => doc.undo()}
    />
    <IconButton
      icon={Redo2}
      label={doc.redoLabel ? tr('Redo {0}', tx(doc.redoLabel).toLowerCase()) : tr('Redo')}
      shortcut={keymap.label('edit.redo')}
      disabled={!doc.canRedo}
      onclick={() => doc.redo()}
    />
  </div>

  <div class="tools" role="toolbar" aria-label={tr('Tools')} data-tour="tools">
    {#each TOOLS as tool (tool.id)}
      <IconButton
        icon={tool.icon}
        label={tool.comingIn
          ? tr('{0} (coming in {1})', tx(tool.label), tool.comingIn)
          : tool.id === 'shape'
            ? tr('Shapes: {0}', tx(shapeLabel))
            : tool.id === 'balloon'
              ? tr('Balloons: {0}', tx(balloonKindLabel(editor.balloonKind)))
              : tool.label}
        shortcut={keymap.label(tool.id === 'shape' ? `shape.${editor.shapeKind}` : `tool.${tool.id}`)}
        active={editor.tool === tool.id}
        aria-disabled={tool.comingIn ? 'true' : undefined}
        class={tool.comingIn ? 'soon' : ''}
        onclick={(e) => {
          if (tool.comingIn) comingSoon(tool.label, tool.comingIn);
          else if (tool.id === 'shape') {
            const r = e.currentTarget.getBoundingClientRect();
            editor.tool = 'shape';
            shapeMenu = { open: true, x: r.left, y: r.bottom + 6 };
          } else if (tool.id === 'balloon') {
            const r = e.currentTarget.getBoundingClientRect();
            editor.tool = 'balloon';
            balloonMenu = { open: true, x: r.left, y: r.bottom + 6 };
          } else editor.tool = tool.id;
        }}
      />
    {/each}
    <div class="divider"></div>
    <IconButton
      icon={LayoutTemplate}
      label={tr('Layout templates')}
      active={editor.templatesOpen}
      disabled={editor.view === 'storyboard'}
      onclick={() => {
        editor.templatesOpen = !editor.templatesOpen;
        if (editor.templatesOpen) editor.assetsOpen = editor.fxOpen = false;
      }}
    />
    <IconButton
      icon={Images}
      label={tr('Asset library')}
      active={editor.assetsOpen}
      disabled={editor.view === 'storyboard'}
      onclick={() => {
        editor.assetsOpen = !editor.assetsOpen;
        if (editor.assetsOpen) editor.templatesOpen = editor.fxOpen = false;
      }}
    />
    <IconButton
      icon={Sparkles}
      label={tr('Comic effects')}
      shortcut={keymap.label('fx.gallery')}
      active={editor.fxOpen}
      disabled={editor.view === 'storyboard'}
      onclick={() => {
        editor.fxOpen = !editor.fxOpen;
        if (editor.fxOpen) editor.templatesOpen = editor.assetsOpen = false;
      }}
    />
  </div>

  <div class="right">
    <IconButton
      icon={BookText}
      label={tr('Lettering tools')}
      active={letteringMenu.open}
      onclick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        letteringMenu = { open: true, x: r.left, y: r.bottom + 6 };
      }}
    />
    <IconButton
      icon={Eye}
      label={tr('View options')}
      active={viewMenu.open}
      disabled={editor.view === 'storyboard'}
      onclick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        viewMenu = { open: true, x: r.left, y: r.bottom + 6 };
      }}
    />
    <IconButton
      icon={LayoutDashboard}
      label={editor.view === 'storyboard' ? tr('Back to canvas') : tr('Storyboard')}
      active={editor.view === 'storyboard'}
      onclick={() => {
        editor.view = editor.view === 'storyboard' ? 'canvas' : 'storyboard';
        if (editor.view === 'storyboard') editor.inspectorTab = 'page';
      }}
    />
    <div class="zoom" role="group" aria-label={tr('Zoom')} hidden={editor.view === 'storyboard'}>
      <IconButton
        icon={Minus}
        label={tr('Zoom out')}
        shortcut={keymap.label('view.zoomOut')}
        size="sm"
        onclick={() => editor.zoomBy(1 / 1.25)}
      />
      <button
        type="button"
        class="zoom-value"
        use:tooltip={{ text: tr('Fit page'), shortcut: keymap.label('view.fit') }}
        onclick={() => editor.fit()}
      >
        {zoomPct}%
      </button>
      <IconButton
        icon={Plus}
        label={tr('Zoom in')}
        shortcut={keymap.label('view.zoomIn')}
        size="sm"
        onclick={() => editor.zoomBy(1.25)}
      />
    </div>
    <IconButton
      icon={WandSparkles}
      label={tr('Assistant')}
      active={assistantLink.panelOpen}
      aria-pressed={assistantLink.panelOpen}
      onclick={() => (assistantLink.panelOpen = !assistantLink.panelOpen)}
    />
    <IconButton
      icon={Bot}
      label={agentLink.status === 'connected' ? tr('AI agent') : tr('Connect AI agent')}
      active={agentLink.status === 'connected'}
      onclick={() => (agentLink.dialogOpen = true)}
    />
    <IconButton
      icon={theme.current === 'light' ? Moon : Sun}
      label={theme.current === 'light' ? tr('Dark theme') : tr('Light theme')}
      onclick={() => theme.toggle()}
    />
    <IconButton
      icon={CircleHelp}
      label={tr('Help')}
      active={helpMenu.open}
      onclick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        helpMenu = { open: true, x: r.left, y: r.bottom + 6 };
      }}
    />
    <IconButton icon={Settings} label={tr('Project settings')} onclick={() => (editor.settingsOpen = true)} />
    <Button
      variant="primary"
      icon={Download}
      onclick={() => (editor.exportOpen = true)}
      title={keymap.label('export.open') ? tr('Export ({0})', keymap.label('export.open')) : tr('Export')}
      data-tour="export"
    >
      {tr('Export')}
    </Button>
  </div>
</header>

<ProjectSettingsDialog bind:open={editor.settingsOpen} />
<FindReplaceDialog bind:open={editor.findOpen} />
<ExportDialog bind:open={editor.exportOpen} />
<ScriptImportDialog bind:open={editor.scriptOpen} />
<PageSpecDialog bind:open={editor.specOpen} />
<ImportFileDialog />
<ContextMenu bind:open={fileMenu.open} x={fileMenu.x} y={fileMenu.y} items={fileItems} label={tr('File')} />
<ContextMenu
  bind:open={letteringMenu.open}
  x={letteringMenu.x}
  y={letteringMenu.y}
  items={letteringItems}
  label={tr('Lettering')}
/>
<ContextMenu
  bind:open={shapeMenu.open}
  x={shapeMenu.x}
  y={shapeMenu.y}
  items={shapeItems}
  label={tr('Shape kind')}
/>
<ContextMenu
  bind:open={balloonMenu.open}
  x={balloonMenu.x}
  y={balloonMenu.y}
  items={balloonItems}
  label={tr('Balloon kind')}
/>
<ContextMenu bind:open={helpMenu.open} x={helpMenu.x} y={helpMenu.y} items={helpItems} label={tr('Help')} />
<ContextMenu
  bind:open={viewMenu.open}
  x={viewMenu.x}
  y={viewMenu.y}
  items={viewItems}
  label={tr('View options')}
/>

<style>
  .topbar {
    position: relative;
    z-index: var(--z-topbar);
    display: grid;
    /* The right group never shrinks under the tools; the project name gives way first. */
    grid-template-columns: minmax(0, 1fr) auto minmax(min-content, 1fr);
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
  /* Narrow windows: tighter spacing, and zoom by keys, wheel or the percentage. */
  @media (max-width: 1180px) {
    .topbar {
      gap: var(--space-3);
      padding: 0 var(--space-3);
    }
    .right {
      gap: var(--space-2);
    }
    .zoom :global(.icon-btn) {
      display: none;
    }
  }
</style>
