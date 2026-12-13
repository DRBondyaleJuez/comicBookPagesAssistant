/**
 * Keyboard chords as canonical strings: modifiers in the order Mod, Alt, Shift,
 * then the key, joined with "+", e.g. "Mod+Shift+g", "Shift+1", "?", "F5".
 * "Mod" is Ctrl, or ⌘ on a Mac. Letters are lower case; named keys keep their
 * KeyboardEvent.key spelling ("Enter", "ArrowUp"); the space bar is "Space".
 *
 * Symbols that need Shift on some layouts ("?", "+") are written without Shift
 * and match whether or not Shift is held, so "?" works on every layout.
 */

/** The parts of a KeyboardEvent a chord is read from. */
export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export interface Chord {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS', 'Fn']);

/** Keys where Shift makes a different chord (letters, digits, brackets, named keys). */
function shiftMatters(key: string): boolean {
  return key.length > 1 || /^[a-z0-9[\]]$/.test(key);
}

function canonicalKey(raw: string): string | null {
  if (!raw) return null;
  if (raw === ' ' || raw.toLowerCase() === 'space') return 'Space';
  if (raw.length === 1) return raw.toLowerCase();
  const lower = raw.toLowerCase();
  const named: Record<string, string> = {
    esc: 'Escape',
    escape: 'Escape',
    enter: 'Enter',
    return: 'Enter',
    tab: 'Tab',
    backspace: 'Backspace',
    delete: 'Delete',
    del: 'Delete',
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
    arrowup: 'ArrowUp',
    arrowdown: 'ArrowDown',
    arrowleft: 'ArrowLeft',
    arrowright: 'ArrowRight',
    home: 'Home',
    end: 'End',
    pageup: 'PageUp',
    pagedown: 'PageDown',
  };
  if (named[lower]) return named[lower];
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(lower)) return lower.toUpperCase();
  return null;
}

/** Parses "Ctrl+Shift+K", "mod+k", "⌘K"-free text forms into a chord; null when invalid. */
export function parseChord(text: string): Chord | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  // "Mod++" ends with the "+" key.
  const parts = trimmed.endsWith('++') ? [...trimmed.slice(0, -2).split('+'), '+'] : trimmed.split('+');
  const chord: Chord = { mod: false, alt: false, shift: false, key: '' };
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!.trim();
    const lower = part.toLowerCase();
    const last = i === parts.length - 1;
    if (
      !last &&
      (lower === 'mod' || lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'meta')
    )
      chord.mod = true;
    else if (!last && (lower === 'alt' || lower === 'option')) chord.alt = true;
    else if (!last && lower === 'shift') chord.shift = true;
    else if (last) {
      const key = canonicalKey(part);
      if (!key) return null;
      chord.key = key;
    } else return null;
  }
  if (!chord.key) return null;
  if (!shiftMatters(chord.key)) chord.shift = false;
  return chord;
}

export function chordToString(c: Chord): string {
  return [c.mod && 'Mod', c.alt && 'Alt', c.shift && 'Shift', c.key].filter(Boolean).join('+');
}

/** The canonical form of a chord written by hand; null when it does not parse. */
export function normalizeChord(text: string): string | null {
  const c = parseChord(text);
  return c ? chordToString(c) : null;
}

/** The chord a key press makes; null for a lone modifier key. */
export function chordFromEvent(e: KeyEventLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  const mod = e.ctrlKey || e.metaKey;
  let key: string | null = null;
  const letter = /^Key([A-Z])$/.exec(e.code);
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  if (e.key.length === 1 && /[a-z]/i.test(e.key)) key = e.key.toLowerCase();
  // Alt (Option on a Mac) turns letters into other characters: fall back to the key's position.
  else if (letter && (e.altKey || mod)) key = letter[1]!.toLowerCase();
  // Digits by position, so Shift+1 is "Shift+1" and not "!".
  else if (digit) key = digit[1]!;
  // Brackets by position only where the key prints a bracket (so "+" on a Spanish keyboard stays "+").
  else if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && '[]{}'.includes(e.key))
    key = e.code === 'BracketLeft' ? '[' : ']';
  // The key above Tab prints º, ^ or a dead accent on other layouts; Ctrl with it is always Ctrl+`.
  else if (e.code === 'Backquote' && mod) key = '`';
  else key = canonicalKey(e.key);
  if (!key) return null;
  return chordToString({ mod, alt: e.altKey, shift: e.shiftKey && shiftMatters(key), key });
}

const MAC_SYMBOLS: Record<string, string> = { Mod: '⌘', Alt: '⌥', Shift: '⇧' };
const KEY_LABELS: Record<string, string> = {
  Escape: 'Esc',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Delete: 'Del',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
};

/** How a chord reads to people: "Ctrl+Shift+G" or "⇧⌘G" on a Mac. */
export function formatChord(chord: string, mac = false): string {
  const c = parseChord(chord);
  if (!c) return chord;
  const key = KEY_LABELS[c.key] ?? (c.key.length === 1 ? c.key.toUpperCase() : c.key);
  if (mac) {
    // Mac order: ⌥⇧⌘K.
    return [c.alt && MAC_SYMBOLS.Alt, c.shift && MAC_SYMBOLS.Shift, c.mod && MAC_SYMBOLS.Mod, key]
      .filter(Boolean)
      .join('');
  }
  return [c.mod && 'Ctrl', c.alt && 'Alt', c.shift && 'Shift', key].filter(Boolean).join('+');
}

/** True for chords without Ctrl/⌘ or a function key: they must not fire while typing in a field. */
export function isPlainChord(chord: string): boolean {
  const c = parseChord(chord);
  return !!c && !c.mod && !/^F\d+$/.test(c.key);
}
