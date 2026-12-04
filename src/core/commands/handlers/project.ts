import { z } from 'zod';
import { ProjectSettingsSchema, liveArea } from '../../model';
import { CommandError, defineCommand } from '../types';

export const renameProject = defineCommand({
  type: 'project.rename',
  payload: z.object({ name: z.string().trim().min(1, 'Name cannot be empty').max(200) }),
  label: () => 'Rename project',
  mergeKey: () => 'project.rename',
  apply: (draft, { name }) => {
    draft.name = name;
  },
});

/**
 * Updates project settings. Page contents are not adapted here; ROADMAP 1.4
 * adds the adaptation options on top of this command.
 */
export const updateSettings = defineCommand({
  type: 'settings.update',
  payload: z.object({ patch: ProjectSettingsSchema.partial() }),
  label: () => 'Change page settings',
  apply: (draft, { patch }) => {
    const next = ProjectSettingsSchema.parse({ ...draft.settings, ...patch });
    const live = liveArea(next);
    if (live.width <= 0 || live.height <= 0) {
      throw new CommandError(
        'no-live-area',
        'Padding leaves no room for panels',
        'Reduce the padding or make the page larger.',
      );
    }
    // A manual size change means the settings no longer match a preset.
    const sizeChanged =
      (patch.width !== undefined && patch.width !== draft.settings.width) ||
      (patch.height !== undefined && patch.height !== draft.settings.height);
    if (sizeChanged && patch.presetId === undefined) delete next.presetId;
    draft.settings = next;
  },
});

export const projectCommands = [renameProject, updateSettings];
