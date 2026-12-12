/** Chapters and pages. */
import { z } from 'zod';
import {
  addChapter as addChapterCommand,
  addPage,
  applyLayoutTemplate,
  removePages as removePagesCommand,
  setChapterSynopsis,
  setPageNotes as setNotesCommand,
  setPageStatus,
  setPageTags as setTagsCommand,
  setPageTitle,
  updateSettings as updateSettingsCommand,
} from '../../commands';
import { pageNumber, PageStatusSchema, ProjectSettingsSchema, type PageId, type Project } from '../../model';
import { chapterId, pageId } from '../fields';
import { panelIdsInOrder } from './layout';
import { requirePage, resolveTemplate } from '../resolve';
import { action, type ActionContext } from '../types';

function layOut(ctx: ActionContext, pageIds: PageId[], ref: string | undefined) {
  if (!ref || !pageIds.length) return;
  const template = resolveTemplate(ctx.project, ref);
  ctx.tx.run(applyLayoutTemplate, { pageIds, layout: template.layout, name: template.name });
}

const pagesWithPanels = (project: Project, pageIds: readonly PageId[]) =>
  pageIds.map((id) => ({
    pageId: id,
    number: pageNumber(project, id),
    panelIds: panelIdsInOrder(project, id),
  }));

const template = z
  .string()
  .optional()
  .describe('A layout for the new pages: a template’s id or name (see listTemplates).');

export const storyActions = {
  addChapter: action({
    summary: 'Adds a chapter at the end, with empty pages.',
    returns: '{ chapterId, pages: [{ pageId, number, panelIds }] }',
    input: z.strictObject({
      title: z.string().max(200).optional(),
      synopsis: z.string().optional(),
      pages: z.number().int().min(0).max(500).default(1).describe('How many pages to start with.'),
      template,
    }),
    label: 'Add chapter',
    run: (ctx, { title, synopsis, pages, template }) => {
      const { chapterId } = ctx.tx.run(addChapterCommand, { title, withPage: false });
      if (synopsis) ctx.tx.run(setChapterSynopsis, { chapterId, synopsis });
      const pageIds = pages ? ctx.tx.run(addPage, { chapterId, count: pages }).pageIds : [];
      layOut(ctx, pageIds, template);
      return { chapterId, pages: pagesWithPanels(ctx.project, pageIds) };
    },
  }),

  addPages: action({
    summary: 'Adds pages to a chapter (the last one unless you name another).',
    returns: '{ chapterId, pages: [{ pageId, number, panelIds }] }, panel ids in reading order',
    input: z.strictObject({
      chapterId: chapterId.optional(),
      count: z.number().int().min(1).max(500).default(1),
      index: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe('Position in the chapter, from 0; default: the end.'),
      template,
    }),
    label: ({ count }) => (count > 1 ? `Add ${count} pages` : 'Add page'),
    run: (ctx, input) => {
      const chapterId = input.chapterId ?? ctx.project.chapters.at(-1)!.id;
      const { pageIds } = ctx.tx.run(addPage, { chapterId, count: input.count, index: input.index });
      layOut(ctx, pageIds, input.template);
      return { chapterId, pages: pagesWithPanels(ctx.project, pageIds) };
    },
  }),

  removePages: action({
    summary: 'Deletes pages with everything on them. It can be undone.',
    returns: '{ removed }',
    input: z.strictObject({ pageIds: z.array(pageId).min(1) }),
    label: ({ pageIds }) => (pageIds.length > 1 ? `Delete ${pageIds.length} pages` : 'Delete page'),
    run: (ctx, { pageIds }) => {
      ctx.tx.run(removePagesCommand, { pageIds });
      return { removed: pageIds.length };
    },
  }),

  setPageNotes: action({
    summary: 'Writes a page’s title, notes (Markdown) or status. Fields left out keep their value.',
    returns: '{ pageId }',
    input: z.strictObject({
      pageId,
      title: z.string().max(200).optional(),
      notes: z.string().optional(),
      status: PageStatusSchema.optional(),
    }),
    label: 'Edit page notes',
    run: (ctx, { pageId, title, notes, status }) => {
      requirePage(ctx.project, pageId);
      if (title !== undefined) ctx.tx.run(setPageTitle, { pageId, title });
      if (notes !== undefined) ctx.tx.run(setNotesCommand, { pageId, notes });
      if (status !== undefined) ctx.tx.run(setPageStatus, { pageIds: [pageId], status });
      return { pageId };
    },
  }),

  setPageTags: action({
    summary: 'Sets who and what is on a page. Each list given replaces the old one.',
    returns: '{ pageId, tags }',
    input: z.strictObject({
      pageId,
      characters: z.array(z.string()).optional(),
      locations: z.array(z.string()).optional(),
      events: z.array(z.string()).optional(),
    }),
    label: 'Edit tags',
    run: (ctx, { pageId, ...groups }) => {
      requirePage(ctx.project, pageId);
      for (const group of ['characters', 'locations', 'events'] as const) {
        const tags = groups[group];
        if (tags) ctx.tx.run(setTagsCommand, { pageId, group, tags });
      }
      const { tags } = requirePage(ctx.project, pageId);
      return {
        pageId,
        tags: { characters: [...tags.characters], locations: [...tags.locations], events: [...tags.events] },
      };
    },
  }),

  updateSettings: action({
    summary:
      'Changes the page format of the whole project: size, bleed, padding, gutter, DPI, reading direction. Pages adapt.',
    returns: '{ changed }, the names of the settings given',
    input: z.strictObject({
      ...ProjectSettingsSchema.partial().shape,
      adapt: z
        .enum(['scale', 'keep', 'refit'])
        .optional()
        .describe(
          'What happens to the pages’ contents: scale with the page, keep sizes, or refit the layout.',
        ),
    }),
    label: 'Change page settings',
    run: (ctx, { adapt, ...patch }) => {
      ctx.tx.run(updateSettingsCommand, { patch, adapt });
      return { changed: Object.keys(patch) };
    },
  }),
};
