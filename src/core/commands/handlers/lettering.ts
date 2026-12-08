import { z } from 'zod';
import type { Draft } from 'immer';
import { applyTemplate, computePanels, validateLayout } from '../../layout';
import {
  expandReplacement,
  findPattern,
  FindError,
  pageReading,
  parseScript,
  placeScriptLines,
  planScript,
  replaceIn,
  templateForPanels,
  type FindOptions,
} from '../../lettering';
import {
  ChapterIdSchema,
  ElementIdSchema,
  PageIdSchema,
  PanelIdSchema,
  createPage,
  flattenElements,
  liveArea,
  orderedPageIds,
  type Element,
  type LayoutGraph,
  type Page,
  type PageId,
  type PanelId,
  type Project,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requireChapter, requirePage } from './helpers';
import { refit } from './text';
import { MIN_PANEL_SIZE } from './layout';

/** Sets a page's hand-made reading order; empty lists go back to automatic. */
export const setReadingOrder = defineCommand({
  type: 'page.setReadingOrder',
  payload: z.object({
    pageId: PageIdSchema,
    panels: z.array(PanelIdSchema).optional(),
    lettering: z.array(ElementIdSchema).optional(),
  }),
  label: () => 'Change reading order',
  apply: (draft, { pageId, panels, lettering }) => {
    const page = requirePage(draft, pageId);
    if (panels) {
      const known = new Set(page.layout.panels.map((p) => p.id));
      page.readingOrder.panels = [...new Set(panels)].filter((id) => known.has(id));
    }
    if (lettering) {
      const known = new Set(flattenElements(page.elements as Element[]).map((e) => e.id));
      page.readingOrder.lettering = [...new Set(lettering)].filter((id) => known.has(id));
    }
  },
});

export const setWordLimits = defineCommand({
  type: 'project.setWordLimits',
  payload: z.object({
    balloon: z.number().int().min(1).max(10000).optional(),
    page: z.number().int().min(1).max(100000).optional(),
  }),
  label: () => 'Change word limits',
  apply: (draft, p) => {
    if (p.balloon !== undefined) draft.wordLimits.balloon = p.balloon;
    if (p.page !== undefined) draft.wordLimits.page = p.page;
  },
});

const FindOptionsSchema = z.object({ matchCase: z.boolean(), wholeWord: z.boolean(), regex: z.boolean() });

function pattern(query: string, options: FindOptions) {
  try {
    return findPattern(query, options);
  } catch (err) {
    throw new CommandError('bad-pattern', err instanceof FindError ? err.message : 'Invalid pattern');
  }
}

type Wordy = Extract<Element, { type: 'balloon' | 'text' | 'sfx' }>;

function wordyElements(page: Draft<Page>): Draft<Wordy>[] {
  return flattenElements(page.elements as Element[]).filter(
    (e): e is Wordy => e.type === 'balloon' || e.type === 'text' || e.type === 'sfx',
  ) as Draft<Wordy>[];
}

function setText(e: Draft<Wordy>, text: string) {
  e.text = text;
  if (e.type !== 'sfx') refit(e);
}

/** Replaces every match in the project, or only in the listed elements. */
export const replaceText = defineCommand({
  type: 'text.replaceAll',
  payload: z.object({
    query: z.string().min(1),
    replacement: z.string(),
    options: FindOptionsSchema,
    /** Limit to these elements; default everywhere. */
    ids: z.array(ElementIdSchema).optional(),
  }),
  label: () => 'Replace all',
  apply: (draft, { query, replacement, options, ids }): { replaced: number } => {
    const re = pattern(query, options);
    const only = ids ? new Set<string>(ids) : null;
    let replaced = 0;
    for (const pageId of orderedPageIds(draft as Project)) {
      const page = draft.pages[pageId];
      if (!page) continue;
      for (const e of wordyElements(page)) {
        if (only && !only.has(e.id)) continue;
        re.lastIndex = 0;
        const count = [...e.text.matchAll(re)].filter((m) => m[0].length).length;
        if (!count) continue;
        replaced += count;
        setText(e, replaceIn(e.text, query, replacement, options));
      }
    }
    return { replaced };
  },
});

/** Replaces one match, found at `start` (refused if the text there changed). */
export const replaceMatch = defineCommand({
  type: 'text.replaceMatch',
  payload: z.object({
    pageId: PageIdSchema,
    id: ElementIdSchema,
    start: z.number().int().nonnegative(),
    query: z.string().min(1),
    replacement: z.string(),
    options: FindOptionsSchema,
  }),
  label: () => 'Replace',
  apply: (draft, { pageId, id, start, query, replacement, options }) => {
    const page = requirePage(draft, pageId);
    const e = wordyElements(page).find((x) => x.id === id);
    if (!e) throw new CommandError('not-found', `Element ${id} has no text on page ${pageId}`);
    const re = pattern(query, options);
    const sticky = new RegExp(re.source, re.flags.replace('g', '') + 'y');
    sticky.lastIndex = start;
    const m = sticky.exec(e.text);
    if (!m || !m[0].length) {
      throw new CommandError('stale', 'The text changed since the search', 'Search again.');
    }
    const value = options.regex ? expandReplacement(replacement, m) : replacement;
    setText(e, e.text.slice(0, start) + value + e.text.slice(start + m[0].length));
  },
});

/**
 * Imports a script: script page 1 goes on the start page (default the
 * chapter's first), the next on the following pages, adding pages at the end
 * of the chapter as needed. Pages with too few panels get a template with
 * enough; each panel's lines become balloons, captions and SFX in reading order.
 */
export const importScript = defineCommand({
  type: 'script.import',
  payload: z.object({
    chapterId: ChapterIdSchema,
    startPageId: PageIdSchema.optional(),
    script: z.string().max(500_000),
  }),
  label: () => 'Import script',
  apply: (draft, { chapterId, startPageId, script }) => {
    const chapter = requireChapter(draft, chapterId);
    if (startPageId && !chapter.pageIds.includes(startPageId)) {
      throw new CommandError('not-found', `Page ${startPageId} is not in this chapter`);
    }
    const parsed = parseScript(script);
    if (!parsed.pages.length || parsed.pages.every((p) => !p.panels.length)) {
      throw new CommandError(
        'empty-script',
        'The script has no pages or panels',
        'Start pages with "PAGE 1".',
      );
    }
    const plan = planScript(draft as Project, parsed, { chapterId, startPageId });
    const live = liveArea(draft.settings);
    const direction = draft.settings.readingDirection;
    const pageIds: PageId[] = [];
    let added = 0;
    parsed.pages.forEach((sp, i) => {
      const planned = plan.pages[i]!;
      let pageId = planned.pageId;
      if (!pageId) {
        const page = createPage(draft.settings);
        draft.pages[page.id] = page;
        chapter.pageIds.push(page.id);
        pageId = page.id;
      }
      const page = draft.pages[pageId]!;
      if (planned.template) {
        const template = templateForPanels(planned.needed);
        const { layout, moved } = applyTemplate(page.layout as LayoutGraph, template.layout, live, direction);
        if (validateLayout(layout, live, { minPanelSize: MIN_PANEL_SIZE }).length) {
          throw new CommandError(
            'invalid-layout',
            `The ${template.name} template does not fit page ${sp.number}`,
          );
        }
        page.layout = layout;
        page.readingOrder.panels = [];
        // Balloons and text tied to a panel follow it to the panel that replaced it.
        for (const e of flattenElements(page.elements as Element[]) as Draft<Element>[]) {
          if ((e.type === 'balloon' || e.type === 'text') && e.containerPanelId) {
            const next = moved.get(e.containerPanelId);
            if (next) e.containerPanelId = next;
            else delete e.containerPanelId;
          }
        }
      }
      const order = pageReading(page as Page, draft.settings).panels;
      const shapes = new Map(computePanels(page.layout as LayoutGraph, draft.settings).map((s) => [s.id, s]));
      sp.panels.forEach((panel) => {
        const target = order[Math.min(panel.number, order.length) - 1];
        if (!target) return;
        const shape = shapes.get(target.id as PanelId);
        if (!shape) return;
        const data = page.layout.panels.find((p) => p.id === target.id);
        if (data && panel.description && !data.notes.trim()) data.notes = panel.description;
        const placed = placeScriptLines(draft as Project, shape.polygon, panel.lines, direction);
        page.elements.push(...(placed as Draft<Element>[]));
        added += placed.length;
      });
      pageIds.push(pageId);
    });
    return { pageIds, elements: added, newPages: plan.newPages };
  },
});

export const letteringCommands = [setReadingOrder, setWordLimits, replaceText, replaceMatch, importScript];
