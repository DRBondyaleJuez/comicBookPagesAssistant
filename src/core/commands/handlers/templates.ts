import { z } from 'zod';
import type { Draft } from 'immer';
import { applyTemplate, isBuiltinTemplate, validateLayout } from '../../layout';
import {
  LayoutGraphSchema,
  LayoutTemplateSchema,
  PageIdSchema,
  TemplateIdSchema,
  liveArea,
  type Element,
  type LayoutGraph,
  type PanelId,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';
import { MIN_PANEL_SIZE } from './layout';

/** Points balloons and text tied to a panel at the panel that replaced it (or unties them). */
function relinkBalloons(elements: Draft<Element>[], moved: Map<PanelId, PanelId>) {
  for (const e of elements) {
    if (e.type === 'group') relinkBalloons(e.children, moved);
    else if ((e.type === 'balloon' || e.type === 'text') && e.containerPanelId) {
      const next = moved.get(e.containerPanelId);
      if (next) e.containerPanelId = next;
      else delete e.containerPanelId;
    }
  }
}

export const applyLayoutTemplate = defineCommand({
  type: 'layout.applyTemplate',
  payload: z.object({
    pageIds: z.array(PageIdSchema).min(1),
    /** The template's layout, in live-area-normalized coordinates (0..1). */
    layout: LayoutGraphSchema,
    /** Shown in the undo history. */
    name: z.string().optional(),
  }),
  label: (p) =>
    p.pageIds.length > 1
      ? `Apply ${p.name ?? 'layout'} to ${p.pageIds.length} pages`
      : `Apply ${p.name ?? 'layout template'}`,
  apply: (draft, { pageIds, layout }) => {
    const live = liveArea(draft.settings);
    for (const pageId of new Set(pageIds)) {
      const page = requirePage(draft, pageId);
      const { layout: next, moved } = applyTemplate(
        page.layout as LayoutGraph,
        layout,
        live,
        draft.settings.readingDirection,
      );
      const issues = validateLayout(next, live, { minPanelSize: MIN_PANEL_SIZE });
      if (issues.length) {
        throw new CommandError(
          'invalid-layout',
          `The template does not fit this page: ${issues[0]!.message}`,
        );
      }
      page.layout = next;
      relinkBalloons(page.elements, moved);
    }
    return { pages: new Set(pageIds).size };
  },
});

export const addTemplate = defineCommand({
  type: 'templates.add',
  payload: z.object({ template: LayoutTemplateSchema }),
  label: () => 'Save layout as template',
  apply: (draft, { template }) => {
    if (isBuiltinTemplate(template.id))
      throw new CommandError('invalid', 'Built-in template ids are reserved');
    if (draft.templates.some((t) => t.id === template.id)) {
      throw new CommandError('duplicate', `Template ${template.id} already exists`);
    }
    draft.templates.push(template);
  },
});

export const removeTemplate = defineCommand({
  type: 'templates.remove',
  payload: z.object({ id: TemplateIdSchema }),
  label: () => 'Delete template',
  apply: (draft, { id }) => {
    const index = draft.templates.findIndex((t) => t.id === id);
    if (index < 0) throw new CommandError('not-found', `Template ${id} is not in this project`);
    draft.templates.splice(index, 1);
  },
});

export const renameTemplate = defineCommand({
  type: 'templates.rename',
  payload: z.object({ id: TemplateIdSchema, name: z.string().trim().min(1).max(80) }),
  label: () => 'Rename template',
  apply: (draft, { id, name }) => {
    const template = draft.templates.find((t) => t.id === id);
    if (!template) throw new CommandError('not-found', `Template ${id} is not in this project`);
    template.name = name;
  },
});

export const templateCommands = [applyLayoutTemplate, addTemplate, removeTemplate, renameTemplate];
