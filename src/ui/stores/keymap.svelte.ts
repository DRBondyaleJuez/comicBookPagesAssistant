import {
  DEFAULT_SHORTCUTS,
  chordFromEvent,
  cleanOverrides,
  formatChord,
  isPlainChord,
  keymapIndex,
  resetShortcut,
  resolveKeymap,
  setShortcut,
  type KeyEventLike,
  type KeymapOverrides,
} from '@core/keymap';
import { getDatabase } from '@services/storage';

const SETTING_KEY = 'keymap';

export const isMac = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac');

/** The app-wide keyboard shortcut map: defaults plus the user's changes, saved in settings. */
class KeymapState {
  overrides = $state<KeymapOverrides>({});
  readonly resolved = $derived(resolveKeymap(this.overrides));
  readonly index = $derived(keymapIndex(this.resolved));

  constructor() {
    void this.load();
  }

  private async load() {
    try {
      const record = await getDatabase().settings.get(SETTING_KEY);
      if (record) this.overrides = cleanOverrides(record.value);
    } catch {
      // No IndexedDB (private mode): defaults only.
    }
  }

  private save() {
    void getDatabase()
      .settings.put({ key: SETTING_KEY, value: $state.snapshot(this.overrides) })
      .catch(() => {});
  }

  /** The action a key press triggers, if any. */
  match(e: KeyEventLike): { id: string; plain: boolean } | null {
    const chord = chordFromEvent(e);
    const id = chord ? this.index.get(chord) : undefined;
    return id && chord ? { id, plain: isPlainChord(chord) } : null;
  }

  keys(id: string): string[] {
    return this.resolved.get(id) ?? [];
  }

  /** The first chord of an action as people read it ("Ctrl+K"), or undefined when unbound. */
  label(id: string): string | undefined {
    const first = this.keys(id)[0];
    return first ? formatChord(first, isMac) : undefined;
  }

  isCustom(id: string): boolean {
    return id in this.overrides;
  }

  /** Sets an action's chords; returns the labels of actions that lost one. */
  set(id: string, keys: string[]): string[] {
    const { overrides, displaced } = setShortcut(this.overrides, id, keys);
    this.overrides = overrides;
    this.save();
    return displaced.map(labelOf);
  }

  reset(id: string): string[] {
    const { overrides, displaced } = resetShortcut(this.overrides, id);
    this.overrides = overrides;
    this.save();
    return displaced.map(labelOf);
  }

  resetAll() {
    this.overrides = {};
    this.save();
  }
}

const labelOf = (id: string) => DEFAULT_SHORTCUTS.find((d) => d.id === id)?.label ?? id;

export const keymap = new KeymapState();
