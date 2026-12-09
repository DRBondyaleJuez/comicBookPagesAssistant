import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHORTCUTS,
  chordFromEvent,
  cleanOverrides,
  findConflicts,
  formatChord,
  isPlainChord,
  keymapIndex,
  normalizeChord,
  resetShortcut,
  resolveKeymap,
  setShortcut,
  type KeyEventLike,
} from '@core/keymap';

const key = (k: string, code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key: k,
  code,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('chords', () => {
  it('normalizes hand-written chords', () => {
    expect(normalizeChord('Ctrl+Shift+K')).toBe('Mod+Shift+k');
    expect(normalizeChord('shift+mod+k')).toBe('Mod+Shift+k');
    expect(normalizeChord('cmd+alt+]')).toBe('Mod+Alt+]');
    expect(normalizeChord('Mod++')).toBe('Mod++');
    expect(normalizeChord('esc')).toBe('Escape');
    expect(normalizeChord('f5')).toBe('F5');
    expect(normalizeChord(' ')).toBeNull();
    expect(normalizeChord('Ctrl+')).toBeNull();
    expect(normalizeChord('Hyper+k')).toBeNull();
  });

  it('drops Shift from symbols that need it on some layouts', () => {
    expect(normalizeChord('Shift+?')).toBe('?');
    expect(normalizeChord('Shift+1')).toBe('Shift+1');
  });

  it('reads key presses as chords', () => {
    expect(chordFromEvent(key('k', 'KeyK', { ctrlKey: true }))).toBe('Mod+k');
    expect(chordFromEvent(key('K', 'KeyK', { metaKey: true, shiftKey: true }))).toBe('Mod+Shift+k');
    expect(chordFromEvent(key('!', 'Digit1', { shiftKey: true }))).toBe('Shift+1');
    expect(chordFromEvent(key('}', 'BracketRight', { ctrlKey: true, shiftKey: true }))).toBe('Mod+Shift+]');
    expect(chordFromEvent(key('?', 'Slash', { shiftKey: true }))).toBe('?');
    expect(chordFromEvent(key('Shift', 'ShiftLeft', { shiftKey: true }))).toBeNull();
    expect(chordFromEvent(key(' ', 'Space'))).toBe('Space');
    expect(chordFromEvent(key('Enter', 'Enter'))).toBe('Enter');
  });

  it('keeps layout characters where the key prints them', () => {
    // On a Spanish keyboard "+" sits where US has "]".
    expect(chordFromEvent(key('+', 'BracketRight', { ctrlKey: true }))).toBe('Mod++');
    // Option on a Mac turns K into "˚": fall back to the key position.
    expect(chordFromEvent(key('˚', 'KeyK', { altKey: true }))).toBe('Alt+k');
    // AZERTY: the letter comes from the layout, not the position.
    expect(chordFromEvent(key('a', 'KeyQ'))).toBe('a');
  });

  it('formats chords for Windows and Mac', () => {
    expect(formatChord('Mod+Shift+g')).toBe('Ctrl+Shift+G');
    expect(formatChord('Mod+Shift+g', true)).toBe('⇧⌘G');
    expect(formatChord('Escape')).toBe('Esc');
    expect(formatChord('?')).toBe('?');
  });

  it('knows which chords must not fire while typing', () => {
    expect(isPlainChord('v')).toBe(true);
    expect(isPlainChord('Shift+1')).toBe(true);
    expect(isPlainChord('Mod+k')).toBe(false);
    expect(isPlainChord('F5')).toBe(false);
  });
});

describe('keymap', () => {
  it('has no conflicts in the defaults and every default parses', () => {
    const resolved = resolveKeymap();
    expect(findConflicts(resolved)).toEqual([]);
    for (const d of DEFAULT_SHORTCUTS) for (const k of d.keys) expect(normalizeChord(k)).toBe(k);
    expect(new Set(DEFAULT_SHORTCUTS.map((d) => d.id)).size).toBe(DEFAULT_SHORTCUTS.length);
  });

  it('maps chords to actions', () => {
    const index = keymapIndex(resolveKeymap());
    expect(index.get('Mod+k')).toBe('palette.open');
    expect(index.get('Mod+y')).toBe('edit.redo');
    expect(index.get('Mod+Shift+z')).toBe('edit.redo');
  });

  it('rebinding takes the chord away from the action that had it', () => {
    const { overrides, displaced } = setShortcut({}, 'tool.select', ['Shift+v', 'h']);
    expect(displaced).toEqual(['tool.hand']);
    const resolved = resolveKeymap(overrides);
    expect(resolved.get('tool.select')).toEqual(['Shift+v', 'h']);
    expect(resolved.get('tool.hand')).toEqual([]);
    expect(findConflicts(resolved)).toEqual([]);
  });

  it('drops overrides that equal the default and resets one action', () => {
    let { overrides } = setShortcut({}, 'view.nodes', ['Mod+Shift+n']);
    expect(overrides).toEqual({ 'view.nodes': ['Mod+Shift+n'] });
    ({ overrides } = resetShortcut(overrides, 'view.nodes'));
    expect(overrides).toEqual({});
  });

  it('reset takes the default back from whoever holds it', () => {
    let { overrides } = setShortcut({}, 'tool.select', []);
    ({ overrides } = setShortcut(overrides, 'tool.text', ['v']));
    const result = resetShortcut(overrides, 'tool.select');
    expect(result.displaced).toEqual(['tool.text']);
    expect(resolveKeymap(result.overrides).get('tool.select')).toEqual(['v']);
    expect(resolveKeymap(result.overrides).get('tool.text')).toEqual([]);
  });

  it('cleans stored overrides', () => {
    expect(cleanOverrides('nope')).toEqual({});
    expect(cleanOverrides({ 'tool.select': ['ctrl+b', 'Hyper+x'], unknown: ['a'] })).toEqual({
      'tool.select': ['Mod+b'],
    });
  });
});
