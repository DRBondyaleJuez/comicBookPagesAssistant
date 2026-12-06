import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAdjustment } from '@core/imaging';
import { PresetLibrary } from '@services/imaging/presets';
import { CbpmDatabase } from '@services/storage';

let db: CbpmDatabase;

beforeEach(() => {
  db = new CbpmDatabase(`test-${Math.random()}`);
});
afterEach(async () => {
  await db.delete();
});

describe('PresetLibrary', () => {
  it('saves presets in global settings and skips entries that no longer parse', async () => {
    const lib = new PresetLibrary(db);
    expect(await lib.presets()).toEqual([]);
    const preset = {
      id: 'pst_1',
      name: 'Warm',
      adjustments: [createAdjustment('temperature', { temperature: 40 })],
    };
    await lib.setPresets([preset, { ...preset, id: 'pst_2', name: 'Built', builtIn: true }]);
    await db.settings.put({
      key: 'imaging.presets',
      value: [...((await db.settings.get('imaging.presets'))!.value as unknown[]), { id: 'bad' }],
    });
    const loaded = await lib.presets();
    expect(loaded.map((p) => p.name)).toEqual(['Warm', 'Built']);
    expect(loaded[0]!.adjustments[0]!.params.temperature).toBe(40);
    expect('builtIn' in loaded[1]!).toBe(false);
  });
});
