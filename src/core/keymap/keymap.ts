import { z } from 'zod';
import { normalizeChord } from './chords';

export type ShortcutGroup = 'General' | 'Edit' | 'Arrange' | 'View' | 'Tools' | 'Shapes';

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  'General',
  'Tools',
  'Shapes',
  'Edit',
  'Arrange',
  'View',
];

/** An action that has a rebindable keyboard shortcut. */
export interface ShortcutDef {
  id: string;
  label: string;
  group: ShortcutGroup;
  /** Default chords, canonical (see chords.ts). The first is the one shown in menus. */
  keys: readonly string[];
}

const def = (id: string, label: string, group: ShortcutGroup, ...keys: string[]): ShortcutDef => ({
  id,
  label,
  group,
  keys,
});

/** Every rebindable shortcut with its default keys. */
export const DEFAULT_SHORTCUTS: readonly ShortcutDef[] = [
  def('palette.open', 'Command palette', 'General', 'Mod+k'),
  def('help.shortcuts', 'Keyboard shortcuts', 'General', '?'),
  def('edit.undo', 'Undo', 'General', 'Mod+z'),
  def('edit.redo', 'Redo', 'General', 'Mod+Shift+z', 'Mod+y'),
  def('find.open', 'Find and replace', 'General', 'Mod+f'),
  def('export.open', 'Export', 'General', 'Mod+e'),
  def('file.saveVersion', 'Save version', 'General', 'Mod+Alt+s'),
  def('console.toggle', 'Automation console', 'General', 'Mod+`'),

  def('tool.select', 'Select', 'Tools', 'v'),
  def('tool.hand', 'Hand (pan)', 'Tools', 'h'),
  def('tool.split', 'Split panels', 'Tools', 's'),
  def('tool.line', 'Divider lines', 'Tools', 'l'),
  def('tool.text', 'Text', 'Tools', 't'),
  def('tool.balloon', 'Balloons', 'Tools', 'b'),
  def('tool.sfx', 'SFX lettering', 'Tools', 'x'),
  def('canvas.pointer', 'Keyboard pointer on the canvas', 'Tools', 'c'),
  def('image.edit', 'Edit the selected image', 'Tools', 'i'),
  def('fx.gallery', 'Comic effects', 'Tools', 'Shift+f'),

  def('shape.rect', 'Rectangle', 'Shapes', 'r'),
  def('shape.ellipse', 'Ellipse', 'Shapes', 'e'),
  def('shape.star', 'Star / burst', 'Shapes', 'k'),
  def('shape.polygon', 'Polygon', 'Shapes', 'y'),
  def('shape.path', 'Pen', 'Shapes', 'p'),

  def('edit.selectAll', 'Select all', 'Edit', 'Mod+a'),
  def('edit.copy', 'Copy', 'Edit', 'Mod+c'),
  def('edit.cut', 'Cut', 'Edit', 'Mod+x'),
  def('edit.paste', 'Paste', 'Edit', 'Mod+v'),
  def('edit.duplicate', 'Duplicate', 'Edit', 'Mod+d'),

  def('arrange.group', 'Group', 'Arrange', 'Mod+g'),
  def('arrange.ungroup', 'Ungroup', 'Arrange', 'Mod+Shift+g'),
  def('arrange.lock', 'Lock or unlock', 'Arrange', 'Mod+Shift+l'),
  def('arrange.hide', 'Hide', 'Arrange', 'Mod+Shift+h'),
  def('arrange.forward', 'Bring forward', 'Arrange', 'Mod+]'),
  def('arrange.backward', 'Send backward', 'Arrange', 'Mod+['),
  def('arrange.front', 'Bring to front', 'Arrange', 'Mod+Shift+]'),
  def('arrange.back', 'Send to back', 'Arrange', 'Mod+Shift+['),

  def('view.zoomIn', 'Zoom in', 'View', 'Mod+=', 'Mod++'),
  def('view.zoomOut', 'Zoom out', 'View', 'Mod+-'),
  def('view.fit', 'Fit page', 'View', 'Shift+1', 'Mod+0'),
  def('view.fitWidth', 'Fit width', 'View', 'Shift+2'),
  def('view.actualSize', '100% (actual size)', 'View', 'Shift+0'),
  def('view.nodes', 'Show layout nodes', 'View', 'n'),
  def('view.spread', 'Spread view (facing pages)', 'View', 'Shift+s'),
  def('view.onion', 'Onion skin (previous page)', 'View', 'Shift+o'),
  def('view.overview', 'Chapter overview', 'View', 'Shift+c'),
  def('view.reader', 'Reader mode', 'View', 'F5'),
];

/** Keys that are not rebindable: they depend on what is selected or on the active tool. */
export const FIXED_SHORTCUTS: readonly { group: ShortcutGroup | 'Canvas'; label: string; keys: string[] }[] =
  [
    {
      group: 'Canvas',
      label: 'Nudge the selection or move a divider (Shift: 10 steps)',
      keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
    },
    { group: 'Canvas', label: 'Select the next panel, element or divider (Shift: previous)', keys: ['Tab'] },
    {
      group: 'Canvas',
      label: 'With a drawing tool: move the keyboard pointer (Shift: 10 steps)',
      keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
    },
    { group: 'Canvas', label: 'Click with the keyboard pointer', keys: ['Enter'] },
    { group: 'Canvas', label: 'Start or end a drag with the keyboard pointer', keys: ['Space'] },
    { group: 'Canvas', label: 'Delete the selection', keys: ['Delete', 'Backspace'] },
    { group: 'Canvas', label: 'Deselect, leave a group or finish editing', keys: ['Escape'] },
    { group: 'Canvas', label: 'Edit the selected text, or reframe the selected image', keys: ['Enter'] },
    { group: 'Canvas', label: 'Pan from any tool (hold)', keys: ['Space'] },
    { group: 'Canvas', label: 'Switch the split direction (split tool)', keys: ['Tab'] },
    { group: 'Canvas', label: 'Keep the angle, or a square shape (hold while dragging)', keys: ['Shift'] },
    { group: 'Canvas', label: 'Draw from the center; drag a panel image to swap it (hold)', keys: ['Alt'] },
    { group: 'Canvas', label: 'Turn snapping off while dragging (hold)', keys: ['Mod'] },
  ];

/** Stored user changes: action id to its chords ([] = no shortcut). */
export type KeymapOverrides = Record<string, string[]>;

export const KeymapOverridesSchema = z.record(z.string(), z.array(z.string()));

/** Every action's chords after applying the overrides, in DEFAULT_SHORTCUTS order. */
export function resolveKeymap(
  overrides: KeymapOverrides = {},
  defs: readonly ShortcutDef[] = DEFAULT_SHORTCUTS,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const d of defs) {
    const own = overrides[d.id];
    const keys = own ? own.map(normalizeChord).filter((k): k is string => !!k) : [...d.keys];
    out.set(d.id, [...new Set(keys)]);
  }
  return out;
}

/** Chord to action. When two actions share a chord the first one listed wins. */
export function keymapIndex(resolved: Map<string, string[]>): Map<string, string> {
  const index = new Map<string, string>();
  for (const [id, keys] of resolved) for (const k of keys) if (!index.has(k)) index.set(k, id);
  return index;
}

/** Chords bound to more than one action. */
export function findConflicts(resolved: Map<string, string[]>): { chord: string; ids: string[] }[] {
  const by = new Map<string, string[]>();
  for (const [id, keys] of resolved) for (const k of keys) by.set(k, [...(by.get(k) ?? []), id]);
  return [...by].filter(([, ids]) => ids.length > 1).map(([chord, ids]) => ({ chord, ids }));
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((k, i) => k === b[i]);
}

/**
 * Sets an action's chords. Any other action using one of them loses it, so a
 * chord always belongs to one action. Overrides equal to the default are
 * dropped. Returns the new overrides and the ids that lost a chord.
 */
export function setShortcut(
  overrides: KeymapOverrides,
  id: string,
  keys: readonly string[],
  defs: readonly ShortcutDef[] = DEFAULT_SHORTCUTS,
): { overrides: KeymapOverrides; displaced: string[] } {
  const chords = [...new Set(keys.map(normalizeChord).filter((k): k is string => !!k))];
  const resolved = resolveKeymap(overrides, defs);
  const next: KeymapOverrides = { ...overrides, [id]: chords };
  const displaced: string[] = [];
  for (const [other, otherKeys] of resolved) {
    if (other === id) continue;
    const kept = otherKeys.filter((k) => !chords.includes(k));
    if (kept.length !== otherKeys.length) {
      next[other] = kept;
      displaced.push(other);
    }
  }
  for (const d of defs) if (next[d.id] && sameKeys(next[d.id]!, d.keys)) delete next[d.id];
  return { overrides: next, displaced };
}

/** Back to the default chords for one action (taking them from whichever action holds them now). */
export function resetShortcut(
  overrides: KeymapOverrides,
  id: string,
  defs: readonly ShortcutDef[] = DEFAULT_SHORTCUTS,
): { overrides: KeymapOverrides; displaced: string[] } {
  const d = defs.find((x) => x.id === id);
  if (!d) return { overrides, displaced: [] };
  return setShortcut(overrides, id, d.keys, defs);
}

/** Drops overrides for unknown actions and chords that do not parse. */
export function cleanOverrides(
  raw: unknown,
  defs: readonly ShortcutDef[] = DEFAULT_SHORTCUTS,
): KeymapOverrides {
  const parsed = KeymapOverridesSchema.safeParse(raw);
  if (!parsed.success) return {};
  const known = new Set(defs.map((d) => d.id));
  const out: KeymapOverrides = {};
  for (const [id, keys] of Object.entries(parsed.data)) {
    if (!known.has(id)) continue;
    out[id] = keys.map(normalizeChord).filter((k): k is string => !!k);
  }
  return out;
}
