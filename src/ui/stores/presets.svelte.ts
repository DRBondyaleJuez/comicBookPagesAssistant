import { cloneAdjustments, type StackPreset } from '@core/imaging';
import { newId, type Adjustment } from '@core/model';
import { PresetLibrary } from '@services/imaging';

/** Svelte adapter over the user's saved adjustment presets. */
export class PresetLibraryStore {
  presets = $state<StackPreset[]>([]);
  loaded = $state(false);
  private loading: Promise<void> | null = null;

  constructor(private readonly backend: PresetLibrary = new PresetLibrary()) {}

  load(): Promise<void> {
    this.loading ??= (async () => {
      try {
        this.presets = await this.backend.presets();
      } catch {
        // No IndexedDB (private mode): only the built-in presets show.
      }
      this.loaded = true;
    })();
    return this.loading;
  }

  /** Saves a stack under a name (replacing a preset with the same name). */
  save(name: string, adjustments: readonly Adjustment[]): StackPreset {
    const preset: StackPreset = {
      id: newId('preset'),
      name: name.trim(),
      adjustments: cloneAdjustments(adjustments),
    };
    this.presets = [...this.presets.filter((p) => p.name !== preset.name), preset];
    void this.persist();
    return preset;
  }

  remove(id: string) {
    this.presets = this.presets.filter((p) => p.id !== id);
    void this.persist();
  }

  private persist() {
    return this.backend.setPresets($state.snapshot(this.presets) as StackPreset[]).catch(() => {});
  }
}

let shared: PresetLibraryStore | null = null;

export function getPresetLibrary(): PresetLibraryStore {
  shared ??= new PresetLibraryStore();
  return shared;
}
