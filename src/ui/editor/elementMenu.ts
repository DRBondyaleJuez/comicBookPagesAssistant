import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
import ArrowUpToLine from '@lucide/svelte/icons/arrow-up-to-line';
import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
import Copy from '@lucide/svelte/icons/copy';
import CopyPlus from '@lucide/svelte/icons/copy-plus';
import EyeOff from '@lucide/svelte/icons/eye-off';
import Group from '@lucide/svelte/icons/group';
import Lock from '@lucide/svelte/icons/lock';
import Scissors from '@lucide/svelte/icons/scissors';
import Trash2 from '@lucide/svelte/icons/trash-2';
import Ungroup from '@lucide/svelte/icons/ungroup';
import Wand from '@lucide/svelte/icons/wand-sparkles';
import type { MenuItem } from '../components';
import type { ElementActions } from './elementActions';

const isMac = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac');
const mod = isMac ? '⌘' : 'Ctrl+';

/** Image editing entries when the selection shows images. */
function imageMenuItems(actions: ElementActions): MenuItem[] {
  const targets = actions.selectedImageTargets;
  if (!targets.length) return [];
  return [
    { label: 'Edit image…', icon: Wand, shortcut: 'I', run: () => actions.editImage() },
    { label: 'Copy adjustments', run: () => actions.copyAdjustments() },
    {
      label: targets.length > 1 ? `Paste adjustments to ${targets.length} images` : 'Paste adjustments',
      disabled: !actions.canPasteAdjustments,
      run: () => actions.pasteAdjustments(),
    },
    { kind: 'separator' },
  ];
}

/** Menu for the selected elements (canvas right-click, layers panel). */
export function elementMenuItems(actions: ElementActions): MenuItem[] {
  if (!actions.hasSelection) {
    return [
      ...imageMenuItems(actions),
      {
        label: 'Paste',
        icon: ClipboardPaste,
        shortcut: `${mod}V`,
        disabled: !actions.canPaste,
        run: () => actions.paste(),
      },
      { label: 'Select all', shortcut: `${mod}A`, run: () => actions.selectAll() },
    ];
  }
  const page = actions.page;
  const selected = new Set(actions.selected);
  const elements = page?.elements.filter((e) => selected.has(e.id)) ?? [];
  const allLocked = elements.every((e) => e.locked);
  const allAbove = elements.every((e) => e.zLayer === 'above');
  const allBelow = elements.every((e) => e.zLayer === 'below');
  return [
    ...imageMenuItems(actions),
    { label: 'Cut', icon: Scissors, shortcut: `${mod}X`, run: () => actions.cut() },
    { label: 'Copy', icon: Copy, shortcut: `${mod}C`, run: () => actions.copy() },
    {
      label: 'Paste',
      icon: ClipboardPaste,
      shortcut: `${mod}V`,
      disabled: !actions.canPaste,
      run: () => actions.paste(),
    },
    { label: 'Duplicate', icon: CopyPlus, shortcut: `${mod}D`, run: () => actions.duplicate() },
    { kind: 'separator' },
    { label: 'Group', icon: Group, shortcut: `${mod}G`, run: () => actions.group() },
    ...(actions.canUngroup
      ? [{ label: 'Ungroup', icon: Ungroup, shortcut: `${mod}Shift+G`, run: () => actions.ungroup() }]
      : []),
    ...(elements.length === 1 && elements[0]!.type === 'group'
      ? [{ label: 'Edit group', run: () => actions.enterGroup(elements[0]!.id) }]
      : []),
    { kind: 'separator' },
    {
      label: 'Bring to front',
      icon: ArrowUpToLine,
      shortcut: `${mod}Shift+]`,
      run: () => actions.reorder('front'),
    },
    { label: 'Bring forward', shortcut: `${mod}]`, run: () => actions.reorder('forward') },
    { label: 'Send backward', shortcut: `${mod}[`, run: () => actions.reorder('backward') },
    {
      label: 'Send to back',
      icon: ArrowDownToLine,
      shortcut: `${mod}Shift+[`,
      run: () => actions.reorder('back'),
    },
    { label: 'Move above panels', checked: allAbove, run: () => actions.setLayer('above') },
    { label: 'Move below panels', checked: allBelow, run: () => actions.setLayer('below') },
    { kind: 'separator' },
    {
      label: allLocked ? 'Unlock' : 'Lock',
      icon: Lock,
      shortcut: `${mod}Shift+L`,
      run: () => actions.toggleLock(),
    },
    { label: 'Hide', icon: EyeOff, shortcut: `${mod}Shift+H`, run: () => actions.hide() },
    {
      label: 'Delete',
      icon: Trash2,
      shortcut: 'Del',
      danger: true,
      disabled: allLocked,
      run: () => actions.delete(),
    },
  ];
}
