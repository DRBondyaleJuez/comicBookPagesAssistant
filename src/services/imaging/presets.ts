import { StackPresetSchema, type StackPreset } from '@core/imaging';
import { getDatabase, type CbpmDatabase } from '../storage/db';

const KEY = 'imaging.presets';

/** The user's saved adjustment presets, shared by every project (IndexedDB settings table). */
export class PresetLibrary {
  constructor(private readonly db: CbpmDatabase = getDatabase()) {}

  /** Saved presets; entries that no longer parse are skipped. */
  async presets(): Promise<StackPreset[]> {
    const row = await this.db.settings.get(KEY);
    if (!Array.isArray(row?.value)) return [];
    return row.value.flatMap((p) => {
      const parsed = StackPresetSchema.safeParse(p);
      return parsed.success ? [parsed.data] : [];
    });
  }

  async setPresets(list: readonly StackPreset[]): Promise<void> {
    const plain = list.map(({ id, name, adjustments }) => ({ id, name, adjustments }));
    await this.db.settings.put({ key: KEY, value: JSON.parse(JSON.stringify(plain)) });
  }
}
