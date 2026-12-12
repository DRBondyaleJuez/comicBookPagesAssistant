import type { LucideIcon } from '@lucide/svelte';
import BookOpen from '@lucide/svelte/icons/book-open';
import BookText from '@lucide/svelte/icons/book-text';
import LayoutGrid from '@lucide/svelte/icons/layout-grid';
import Sparkles from '@lucide/svelte/icons/sparkles';
import History from '@lucide/svelte/icons/history';
import Copy from '@lucide/svelte/icons/copy';
import Download from '@lucide/svelte/icons/download';
import FileDown from '@lucide/svelte/icons/file-down';
import FilePlus from '@lucide/svelte/icons/file-plus';
import FileUp from '@lucide/svelte/icons/file-up';
import FolderPlus from '@lucide/svelte/icons/folder-plus';
import House from '@lucide/svelte/icons/house';
import Images from '@lucide/svelte/icons/images';
import Keyboard from '@lucide/svelte/icons/keyboard';
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
import LayoutTemplate from '@lucide/svelte/icons/layout-template';
import Maximize from '@lucide/svelte/icons/maximize';
import Contrast from '@lucide/svelte/icons/contrast';
import Moon from '@lucide/svelte/icons/moon';
import Redo2 from '@lucide/svelte/icons/redo-2';
import Scale from '@lucide/svelte/icons/scale';
import Search from '@lucide/svelte/icons/search';
import Settings from '@lucide/svelte/icons/settings';
import Signpost from '@lucide/svelte/icons/signpost';
import Bot from '@lucide/svelte/icons/bot';
import { agentLink } from '../agent/agentLink.svelte';
import { assistantLink } from '../assistant/assistantLink.svelte';
import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
import SquareTerminal from '@lucide/svelte/icons/square-terminal';
import Undo2 from '@lucide/svelte/icons/undo-2';
import ZoomIn from '@lucide/svelte/icons/zoom-in';
import ZoomOut from '@lucide/svelte/icons/zoom-out';
import { addChapter, addPage, duplicatePages, addGuide } from '@core/commands';
import { getChapterOfPage } from '@core/model';
import type { DocumentState } from '../stores/document.svelte';
import type { EditorState } from '../stores/editor.svelte';
import type { ProjectSession } from '../stores/session.svelte';
import { tr, tx } from '@ui/i18n';
import Info from '@lucide/svelte/icons/info';
import { about } from '../about/about.svelte';
import { appSettings } from '../settings/settingsState.svelte';
import { theme } from '../theme/theme.svelte';
import { router } from '../router.svelte';
import { openCbpmForImport, pickCbpmFile } from '../files/open';
import { tour } from '../tour/tourState.svelte';
import type { ElementActions } from './elementActions';
import { SHAPE_KINDS, TOOLS } from './tools';

/** One thing the command palette can run. */
export interface PaletteAction {
  /** Stable id; matches the keymap id when the action has a shortcut. */
  id: string;
  label: string;
  group: string;
  /** Extra words the palette searches. */
  keywords?: string;
  icon?: LucideIcon;
  enabled: boolean;
  run: () => void;
}

export interface ActionContext {
  doc: DocumentState;
  editor: EditorState;
  actions: ElementActions;
  session: ProjectSession;
}

type Overlay =
  'trim' | 'bleed' | 'liveArea' | 'safeArea' | 'grid' | 'centerLines' | 'guides' | 'readingOrder';

/**
 * Every action the palette offers, built from the current state (call it
 * inside a $derived). Actions with shortcuts use the keymap ids so the
 * palette shows their keys.
 */
export function buildActions({ doc, editor, actions, session }: ActionContext): PaletteAction[] {
  const canvas = editor.view === 'canvas';
  const pageId = editor.currentPageId;
  const list: PaletteAction[] = [];
  const add = (a: Omit<PaletteAction, 'enabled'> & { enabled?: boolean }) =>
    list.push({ ...a, enabled: a.enabled ?? true });

  add({
    id: 'edit.undo',
    label: doc.undoLabel ? tr('Undo {0}', tx(doc.undoLabel).toLowerCase()) : 'Undo',
    group: 'Edit',
    icon: Undo2,
    enabled: doc.canUndo,
    run: () => doc.undo(),
  });
  add({
    id: 'edit.redo',
    label: doc.redoLabel ? tr('Redo {0}', tx(doc.redoLabel).toLowerCase()) : 'Redo',
    group: 'Edit',
    icon: Redo2,
    enabled: doc.canRedo,
    run: () => doc.redo(),
  });

  for (const t of TOOLS) {
    if (t.id === 'shape') continue;
    add({
      id: `tool.${t.id}`,
      label: `${t.label} tool`,
      group: 'Tools',
      icon: t.icon,
      run: () => (editor.tool = t.id),
    });
  }
  for (const k of SHAPE_KINDS) {
    add({
      id: `shape.${k.kind}`,
      label: `${k.label} tool`,
      group: 'Tools',
      keywords: 'shape draw',
      enabled: canvas,
      run: () => {
        editor.shapeKind = k.kind;
        editor.tool = 'shape';
      },
    });
  }

  const sel = canvas && actions.hasSelection;
  add({
    id: 'edit.selectAll',
    label: 'Select all',
    group: 'Edit',
    enabled: canvas,
    run: () => actions.selectAll(),
  });
  add({ id: 'edit.copy', label: 'Copy', group: 'Edit', enabled: sel, run: () => void actions.copy() });
  add({ id: 'edit.cut', label: 'Cut', group: 'Edit', enabled: sel, run: () => actions.cut() });
  add({
    id: 'edit.paste',
    label: 'Paste',
    group: 'Edit',
    enabled: canvas && actions.canPaste,
    run: () => actions.paste(),
  });
  add({
    id: 'edit.duplicate',
    label: 'Duplicate selection',
    group: 'Edit',
    icon: Copy,
    enabled: sel,
    run: () => actions.duplicate(),
  });
  add({
    id: 'image.edit',
    label: 'Edit image (adjustments)',
    group: 'Edit',
    keywords: 'brightness contrast levels',
    enabled: canvas && actions.selectedImageTargets.length > 0,
    run: () => void actions.editImage(),
  });
  add({ id: 'arrange.group', label: 'Group', group: 'Arrange', enabled: sel, run: () => actions.group() });
  add({
    id: 'arrange.ungroup',
    label: 'Ungroup',
    group: 'Arrange',
    enabled: canvas && actions.canUngroup,
    run: () => actions.ungroup(),
  });
  add({
    id: 'arrange.lock',
    label: 'Lock or unlock',
    group: 'Arrange',
    enabled: sel,
    run: () => actions.toggleLock(),
  });
  add({ id: 'arrange.hide', label: 'Hide', group: 'Arrange', enabled: sel, run: () => actions.hide() });
  add({
    id: 'arrange.forward',
    label: 'Bring forward',
    group: 'Arrange',
    keywords: 'order z',
    enabled: sel,
    run: () => actions.reorder('forward'),
  });
  add({
    id: 'arrange.backward',
    label: 'Send backward',
    group: 'Arrange',
    keywords: 'order z',
    enabled: sel,
    run: () => actions.reorder('backward'),
  });
  add({
    id: 'arrange.front',
    label: 'Bring to front',
    group: 'Arrange',
    keywords: 'order z top',
    enabled: sel,
    run: () => actions.reorder('front'),
  });
  add({
    id: 'arrange.back',
    label: 'Send to back',
    group: 'Arrange',
    keywords: 'order z bottom',
    enabled: sel,
    run: () => actions.reorder('back'),
  });

  add({
    id: 'view.zoomIn',
    label: 'Zoom in',
    group: 'View',
    icon: ZoomIn,
    enabled: canvas,
    run: () => editor.zoomBy(1.25),
  });
  add({
    id: 'view.zoomOut',
    label: 'Zoom out',
    group: 'View',
    icon: ZoomOut,
    enabled: canvas,
    run: () => editor.zoomBy(1 / 1.25),
  });
  add({
    id: 'view.fit',
    label: 'Fit page',
    group: 'View',
    icon: Maximize,
    enabled: canvas,
    run: () => editor.fit(),
  });
  add({
    id: 'view.fitWidth',
    label: 'Fit width',
    group: 'View',
    enabled: canvas,
    run: () => editor.fitToWidth(),
  });
  add({
    id: 'view.actualSize',
    label: 'Zoom to 100% (actual size)',
    group: 'View',
    enabled: canvas,
    run: () => editor.zoomToPercent(1),
  });
  add({
    id: 'view.nodes',
    label: editor.showNodes ? 'Hide layout nodes' : 'Show layout nodes',
    group: 'View',
    enabled: canvas,
    run: () => editor.toggleNodes(),
  });
  add({
    id: 'view.spread',
    label: editor.spread ? 'Single page view' : 'Spread view (facing pages)',
    group: 'View',
    keywords: 'two pages double',
    enabled: canvas,
    run: () => {
      editor.spread = !editor.spread;
      editor.persistLayout();
    },
  });
  for (const [value, label] of [
    ['previous', 'Onion skin: previous page'],
    ['next', 'Onion skin: next page'],
    ['off', 'Onion skin off'],
  ] as const) {
    if (value === editor.onionSkin) continue;
    add({
      id: value === 'previous' ? 'view.onion' : `view.onion.${value}`,
      label,
      group: 'View',
      keywords: 'overlay continuity ghost',
      enabled: canvas,
      run: () => {
        editor.onionSkin = value;
        editor.persistLayout();
      },
    });
  }
  add({
    id: 'view.overview',
    label: 'Chapter overview',
    group: 'View',
    icon: LayoutGrid,
    keywords: 'all pages grid',
    enabled: canvas,
    run: () => (editor.overviewOpen = true),
  });
  add({
    id: 'view.reader',
    label: 'Reader mode (full screen)',
    group: 'View',
    icon: BookOpen,
    keywords: 'preview read guided panels',
    run: () => (editor.readerOpen = true),
  });
  add({
    id: 'canvas.pointer',
    label: 'Keyboard pointer on the canvas',
    group: 'Tools',
    keywords: 'accessibility arrows cursor',
    enabled: canvas,
    run: () => editor.keyboardPointerRequest++,
  });
  add({
    id: 'view.rulers',
    label: editor.rulers ? 'Hide rulers' : 'Show rulers',
    group: 'View',
    enabled: canvas,
    run: () => {
      editor.rulers = !editor.rulers;
      editor.persistLayout();
    },
  });
  const overlays: [Overlay, string][] = [
    ['grid', 'grid'],
    ['guides', 'guides'],
    ['bleed', 'bleed area'],
    ['trim', 'trim line'],
    ['liveArea', 'live area'],
    ['safeArea', 'safe area'],
    ['centerLines', 'center lines'],
    ['readingOrder', 'reading order numbers'],
  ];
  for (const [key, name] of overlays) {
    add({
      id: `view.overlay.${key}`,
      label: editor.overlays[key] ? tr('Hide {0}', tx(name)) : tr('Show {0}', tx(name)),
      group: 'View',
      keywords: 'overlay toggle',
      enabled: canvas,
      run: () => {
        editor.overlays[key] = !editor.overlays[key];
        editor.persistLayout();
      },
    });
  }
  add({
    id: 'view.snap',
    label: editor.snap.enabled ? 'Turn snapping off' : 'Turn snapping on',
    group: 'View',
    keywords: 'snap magnet',
    enabled: canvas,
    run: () => {
      editor.snap.enabled = !editor.snap.enabled;
      editor.persistLayout();
    },
  });
  add({
    id: 'view.storyboard',
    label: editor.view === 'storyboard' ? 'Back to the canvas' : 'Open the storyboard',
    group: 'View',
    icon: LayoutDashboard,
    keywords: 'overview script',
    run: () => {
      editor.view = editor.view === 'storyboard' ? 'canvas' : 'storyboard';
      if (editor.view === 'storyboard') editor.inspectorTab = 'page';
    },
  });
  add({
    id: 'view.templates',
    label: 'Layout templates',
    group: 'View',
    icon: LayoutTemplate,
    enabled: canvas,
    run: () => {
      editor.templatesOpen = true;
      editor.assetsOpen = editor.fxOpen = false;
    },
  });
  add({
    id: 'file.saveVersion',
    label: 'Save version…',
    group: 'File',
    icon: History,
    keywords: 'snapshot checkpoint backup history',
    run: () => {
      editor.inspectorTab = 'history';
      editor.saveVersionRequest++;
    },
  });
  add({
    id: 'history.open',
    label: 'History and versions',
    group: 'View',
    icon: History,
    keywords: 'undo snapshots restore',
    run: () => (editor.inspectorTab = 'history'),
  });
  add({
    id: 'fx.gallery',
    label: 'Comic effects (focus and speed lines, tones, textures, shadows)',
    group: 'View',
    icon: Sparkles,
    keywords: 'fx effects screentone halftone speed lines focus paper texture shadow',
    enabled: canvas,
    run: () => {
      editor.fxOpen = true;
      editor.assetsOpen = editor.templatesOpen = false;
    },
  });
  add({
    id: 'view.assets',
    label: 'Asset library',
    group: 'View',
    icon: Images,
    keywords: 'images pictures',
    enabled: canvas,
    run: () => {
      editor.assetsOpen = true;
      editor.templatesOpen = editor.fxOpen = false;
    },
  });
  add({
    id: 'console.toggle',
    label: 'Automation console',
    group: 'View',
    icon: SquareTerminal,
    keywords: 'api script javascript agent developer',
    run: () => (editor.consoleOpen = !editor.consoleOpen),
  });
  add({
    id: 'assistant.toggle',
    label: 'Assistant',
    group: 'View',
    icon: WandSparkles,
    keywords: 'ai claude chat ask',
    run: () => (assistantLink.panelOpen = !assistantLink.panelOpen),
  });
  add({
    id: 'agent.connect',
    label: agentLink.status === 'connected' ? 'AI agent' : 'Connect AI agent',
    group: 'View',
    icon: Bot,
    keywords: 'mcp claude assistant pair code',
    run: () => (agentLink.dialogOpen = true),
  });
  add({
    id: 'view.weight',
    label: 'Weight dashboard (comic size)',
    group: 'View',
    icon: Scale,
    keywords: 'size bytes storage',
    enabled: canvas,
    run: () => (editor.weightOpen = true),
  });
  add({
    id: 'view.theme',
    label: theme.current === 'light' ? 'Dark theme' : 'Light theme',
    group: 'View',
    icon: Moon,
    run: () => theme.toggle(),
  });
  add({
    id: 'view.contrast',
    label: 'High contrast',
    group: 'View',
    icon: Contrast,
    keywords: 'theme accessibility',
    enabled: theme.current !== 'contrast',
    run: () => theme.set('contrast'),
  });
  add({
    id: 'app.settings',
    label: 'App settings…',
    group: 'View',
    icon: Settings,
    keywords: 'language idioma español english theme preferences',
    run: () => (appSettings.open = true),
  });
  add({
    id: 'app.about',
    label: 'About',
    group: 'View',
    icon: Info,
    keywords: 'version license help',
    run: () => (about.open = true),
  });
  for (const [axis, label] of [
    ['horizontal', 'Add a horizontal guide'],
    ['vertical', 'Add a vertical guide'],
  ] as const) {
    add({
      id: `guide.add.${axis}`,
      label,
      group: 'View',
      keywords: 'guide ruler',
      enabled: canvas && !!pageId,
      run: () => {
        if (!pageId) return;
        const { width, height } = doc.project.settings;
        // At the pointer on the canvas (mouse or keyboard), or in the middle.
        const at = editor.cursor ?? { x: width / 2, y: height / 2 };
        doc.run(addGuide, {
          scope: editor.guideScope,
          pageId,
          axis,
          position: Math.round((axis === 'vertical' ? at.x : at.y) * 10) / 10,
        });
      },
    });
  }

  add({
    id: 'page.add',
    label: 'Add a page after this one',
    group: 'Pages',
    icon: FilePlus,
    keywords: 'new',
    enabled: !!pageId,
    run: () => {
      const chapter = pageId ? getChapterOfPage(doc.project, pageId) : doc.project.chapters.at(-1);
      if (!chapter) return;
      const index = pageId ? chapter.pageIds.indexOf(pageId) + 1 : chapter.pageIds.length;
      const result = doc.run(addPage, { chapterId: chapter.id, index });
      const id = result?.pageIds[0];
      if (id) editor.openPage(id);
    },
  });
  add({
    id: 'page.duplicate',
    label: 'Duplicate this page',
    group: 'Pages',
    icon: Copy,
    enabled: !!pageId,
    run: () => pageId && doc.run(duplicatePages, { pageIds: [pageId] }),
  });
  add({
    id: 'chapter.add',
    label: 'Add a chapter',
    group: 'Pages',
    icon: FolderPlus,
    keywords: 'new',
    run: () => {
      const result = doc.run(addChapter, {});
      const id = result?.pageIds[0];
      if (id) editor.openPage(id);
    },
  });

  add({
    id: 'find.open',
    label: 'Find and replace',
    group: 'Lettering',
    icon: Search,
    keywords: 'text search',
    run: () => (editor.findOpen = true),
  });
  add({
    id: 'lettering.script',
    label: 'Import script',
    group: 'Lettering',
    icon: BookText,
    keywords: 'dialogue',
    run: () => (editor.scriptOpen = true),
  });
  add({
    id: 'page.spec',
    label: 'Paste page spec…',
    group: 'Lettering',
    icon: BookText,
    keywords: 'json layout agent describe copy',
    run: () => (editor.specOpen = true),
  });

  add({
    id: 'export.open',
    label: 'Export',
    group: 'File',
    icon: Download,
    keywords: 'pdf png cbz print',
    run: () => (editor.exportOpen = true),
  });
  add({
    id: 'file.saveCopy',
    label: 'Save a copy as .cbpm',
    group: 'File',
    icon: FileDown,
    keywords: 'download backup',
    run: () => {
      editor.exportNative = true;
      editor.exportOpen = true;
    },
  });
  add({
    id: 'file.import',
    label: 'Import pages from a file',
    group: 'File',
    icon: FileUp,
    keywords: 'cbpm merge',
    run: () =>
      void pickCbpmFile().then((file) => {
        if (file) void openCbpmForImport(file, editor);
      }),
  });
  add({
    id: 'project.settings',
    label: 'Project settings',
    group: 'File',
    icon: Settings,
    keywords: 'page size bleed dpi',
    run: () => (editor.settingsOpen = true),
  });
  add({
    id: 'app.home',
    label: 'All comics (home)',
    group: 'File',
    icon: House,
    run: () => void session.flush().then(() => router.go({ name: 'home' })),
  });

  add({
    id: 'help.shortcuts',
    label: 'Keyboard shortcuts',
    group: 'Help',
    icon: Keyboard,
    keywords: 'keys cheat sheet hotkeys rebind',
    run: () => (editor.shortcutsOpen = true),
  });
  add({
    id: 'help.tour',
    label: 'Take the tour',
    group: 'Help',
    icon: Signpost,
    keywords: 'onboarding introduction help',
    enabled: canvas,
    run: () => tour.start(),
  });
  return list;
}
