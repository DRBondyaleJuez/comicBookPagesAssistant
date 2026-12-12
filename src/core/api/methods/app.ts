/** Projects, undo, and turning pages into images and files. */
import { z } from 'zod';
import type { DocumentStore } from '../../commands';
import { DEFAULT_EXPORT_SETTINGS, type ExportScope } from '../../export';
import {
  ExportSettingsSchema,
  PAGE_PRESETS,
  ProjectSettingsSchema,
  createProject as makeProject,
  getPreset,
  settingsFromPreset,
} from '../../model';
import { outline } from '../describe';
import { ApiError } from '../errors';
import { chapterId, pageId } from '../fields';
import { requirePage } from '../resolve';
import { appMethod } from '../types';

export function requireStore(store: DocumentStore | null): DocumentStore {
  if (store) return store;
  throw new ApiError(
    'no-project',
    'No project is open',
    'Use listProjects and openProject, or createProject.',
  );
}

const unavailable = (what: string) =>
  new ApiError(
    'unavailable',
    `${what} needs the app running in a browser`,
    'Open the project in the app and use the console there, or connect through the MCP server’s live mode.',
  );

const none = z.strictObject({});

export const appMethods = {
  listProjects: appMethod({
    summary: 'The comics saved in this browser, newest first.',
    returns: '[{ id, name, pages, chapters, updatedAt }]',
    input: none,
    run: ({ host }) => {
      if (!host.listProjects) throw unavailable('The project list');
      return host.listProjects();
    },
  }),

  openProject: appMethod({
    summary: 'Opens a saved comic in the editor.',
    returns: 'The project’s outline, as getProject gives it.',
    input: z.strictObject({ projectId: z.string().min(1) }),
    run: async ({ host }, { projectId }) => {
      if (!host.openProject) throw unavailable('Opening a project');
      await host.openProject(projectId);
      return outline(requireStore(host.store()).project);
    },
  }),

  createProject: appMethod({
    summary: 'Creates a comic from a page preset and opens it (unless open is false).',
    returns: 'The new project’s outline, as getProject gives it.',
    input: z.strictObject({
      name: z.string().trim().min(1).max(200),
      preset: z
        .enum(PAGE_PRESETS.map((p) => p.id) as [string, ...string[]])
        .default('us-comic')
        .describe(`The page size: ${PAGE_PRESETS.map((p) => `${p.id} (${p.name})`).join(', ')}.`),
      settings: ProjectSettingsSchema.partial()
        .optional()
        .describe('Page settings that differ from the preset; lengths in mm.'),
      chapters: z.number().int().min(1).max(100).default(1),
      pagesPerChapter: z.number().int().min(0).max(500).default(1),
      open: z.boolean().default(true),
    }),
    run: async ({ host }, input) => {
      if (!host.addProject) throw unavailable('Creating a project');
      const settings = settingsFromPreset(getPreset(input.preset)!, input.settings);
      const { name, chapters, pagesPerChapter } = input;
      const project = makeProject({ name, settings, chapters, pagesPerChapter });
      await host.addProject(project, input.open);
      return outline(project);
    },
  }),

  undo: appMethod({
    summary:
      'Undoes the last steps. Each call that changed something is one step. With onlyMine it stops at a step somebody else made.',
    returns: '{ undone: [label, …], stoppedAt? }, stoppedAt being a step left alone by onlyMine',
    input: z.strictObject({
      steps: z.number().int().min(1).max(200).default(1),
      onlyMine: z.boolean().default(false),
    }),
    run: ({ host, store }, { steps, onlyMine }) => {
      const s = requireStore(store);
      const undone: string[] = [];
      for (let i = 0; i < steps; i++) {
        const { entries, index } = s.history;
        const last = entries[index - 1];
        if (!last) break;
        if (onlyMine && last.source !== host.source) return { undone, stoppedAt: last.label };
        s.undo();
        undone.push(last.label);
      }
      return { undone };
    },
  }),

  redo: appMethod({
    summary: 'Does undone steps again.',
    returns: '{ redone: [label, …] }',
    input: z.strictObject({ steps: z.number().int().min(1).max(200).default(1) }),
    run: ({ store }, { steps }) => {
      const s = requireStore(store);
      const redone: string[] = [];
      for (let i = 0; i < steps; i++) {
        const { entries, index } = s.history;
        if (!s.redo()) break;
        redone.push(entries[index]!.label);
      }
      return { redone };
    },
  }),

  renderPagePreview: appMethod({
    summary: 'Draws a page exactly as it exports, to look at the result. 96 DPI is enough to judge a layout.',
    returns: '{ pageId, dataUrl, mime, width, height }',
    input: z.strictObject({
      pageId,
      dpi: z.number().int().min(36).max(600).default(96),
      includeBleed: z.boolean().default(false),
      format: z.enum(['png', 'jpeg']).default('png'),
    }),
    run: async ({ host, store }, { pageId, ...options }) => {
      requirePage(requireStore(store).project, pageId);
      if (!host.renderPage) throw unavailable('Drawing pages');
      return { pageId, ...(await host.renderPage(pageId, options)) };
    },
  }),

  exportPages: appMethod({
    summary:
      'Exports pages as images, a print PDF or a CBZ. "download" saves them from the browser (several images come as a ZIP); "data" returns them.',
    returns: '{ files: [{ path, mime, bytes, dataUrl? }] }',
    input: z.strictObject({
      pageIds: z.array(pageId).min(1).optional().describe('Only these pages. Default: the whole comic.'),
      chapterIds: z.array(chapterId).min(1).optional().describe('Only these chapters.'),
      settings: ExportSettingsSchema.partial()
        .default({})
        .describe('Format, resolution and file names; the rest use the export dialog’s defaults.'),
      destination: z.enum(['download', 'data']).default('download'),
    }),
    run: async ({ host, store }, input) => {
      const { project } = requireStore(store);
      if (!host.exportPages) throw unavailable('Exporting pages');
      for (const id of input.pageIds ?? []) requirePage(project, id);
      const scope: ExportScope = input.pageIds
        ? { kind: 'pages', pageIds: input.pageIds }
        : input.chapterIds
          ? { kind: 'chapters', chapterIds: input.chapterIds }
          : { kind: 'project' };
      const settings = { ...DEFAULT_EXPORT_SETTINGS, ...input.settings };
      return { files: await host.exportPages(scope, settings, input.destination) };
    },
  }),
};
