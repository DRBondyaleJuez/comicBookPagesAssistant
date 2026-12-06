import { z } from 'zod';
import { adaptGuides, adaptPage, geometryChanged } from '../../layout';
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

export const AdaptModeSchema = z.enum(['scale', 'keep', 'refit']);

/**
 * Updates project settings. When the page size or padding changes, every page
 * is adapted with `adapt` (default "refit") so layouts stay inside the live area.
 */
export const updateSettings = defineCommand({
  type: 'settings.update',
  payload: z.object({ patch: ProjectSettingsSchema.partial(), adapt: AdaptModeSchema.optional() }),
  label: ({ patch }) =>
    patch.width !== undefined || patch.height !== undefined || patch.padding !== undefined
      ? 'Change page format'
      : 'Change page settings',
  apply: (draft, { patch, adapt = 'refit' }) => {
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

    const previous = ProjectSettingsSchema.parse({ ...draft.settings });
    if (geometryChanged(previous, next)) {
      for (const page of Object.values(draft.pages)) adaptPage(page, previous, next, adapt);
      adaptGuides(draft.guides, previous, next, adapt);
    } else if (previous.defaultGutter !== next.defaultGutter) {
      for (const page of Object.values(draft.pages)) {
        if (page.layout.gutter === previous.defaultGutter) page.layout.gutter = next.defaultGutter;
      }
    }
    draft.settings = next;
  },
});

export const projectCommands = [renameProject, updateSettings];
