import { z } from 'zod';
import { ExportPresetIdSchema, ExportSettingsSchema, newId } from '../../model';
import { CommandError, defineCommand } from '../types';

/**
 * Saves export settings under a name. A preset with the same id, or else the
 * same name, is replaced. Returns the preset's id.
 */
export const saveExportPreset = defineCommand({
  type: 'export.savePreset',
  payload: z.object({
    id: ExportPresetIdSchema.optional(),
    name: z.string().trim().min(1).max(80),
    settings: ExportSettingsSchema,
  }),
  label: (p) => `Save export preset "${p.name}"`,
  apply: (draft, { id, name, settings }) => {
    const existing =
      (id && draft.exportPresets.find((p) => p.id === id)) ||
      draft.exportPresets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      existing.name = name;
      existing.settings = settings;
      return { id: existing.id };
    }
    const preset = { id: id ?? newId('exportPreset'), name, settings };
    draft.exportPresets.push(preset);
    return { id: preset.id };
  },
});

export const deleteExportPreset = defineCommand({
  type: 'export.deletePreset',
  payload: z.object({ id: ExportPresetIdSchema }),
  label: () => 'Delete export preset',
  apply: (draft, { id }) => {
    const i = draft.exportPresets.findIndex((p) => p.id === id);
    if (i < 0) throw new CommandError('not-found', 'That export preset no longer exists');
    draft.exportPresets.splice(i, 1);
  },
});

export const exportCommands = [saveExportPreset, deleteExportPreset];
