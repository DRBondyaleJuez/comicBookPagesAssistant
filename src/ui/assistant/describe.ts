/** One line for each change the assistant makes, such as "Split panel 2 at 40%". */
import type { AssistantMethod } from '@core/bridge';
import { pageReading } from '@core/lettering';
import { flattenElements, pageNumber, type PageId, type Project } from '@core/model';
import { resolveTemplate } from '@core/api';
import { tr, tx } from '../i18n';

/** The parts of the inputs that lines mention. The API has already checked them. */
interface Input {
  pageId?: PageId;
  pageIds?: PageId[];
  panelId?: string;
  panelIds?: string[];
  elementId?: string;
  elementIds?: string[];
  dividerIds?: string[];
  target?: string;
  targets?: string[];
  title?: string;
  count?: number;
  template?: string;
  direction?: string;
  ratio?: number;
  ratios?: number[];
  gutter?: number;
  text?: string;
  image?: string | null;
  steps?: number;
}

const shorten = (text: string, max = 40) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

/** Panel numbers as the person sees them, from the project that still has those panels. */
function panelNumbers(project: Project, ids: readonly string[]): number[] {
  const wanted = new Set(ids);
  for (const page of Object.values(project.pages)) {
    if (!page.layout.panels.some((p) => wanted.has(p.id))) continue;
    return pageReading(page, project.settings)
      .panels.filter((p) => wanted.has(p.id))
      .map((p) => p.number)
      .sort((a, b) => a - b);
  }
  return [];
}

function elementText(project: Project, id: string | undefined): string {
  for (const page of Object.values(project.pages)) {
    const e = flattenElements(page.elements).find((e) => e.id === id);
    if (e) return 'text' in e ? shorten(e.text) : '';
  }
  return '';
}

function templateName(project: Project, template: string): string {
  try {
    return tx(resolveTemplate(project, template).name);
  } catch {
    return template;
  }
}

/** `before` and `after` are the comic around the call. */
export function describeChange(
  method: AssistantMethod,
  given: unknown,
  before: Project,
  after: Project,
): string {
  const input = (given ?? {}) as Input;
  const page = input.pageId ? pageNumber(after, input.pageId) : 0;
  const imageName = input.image ? shorten(after.assets[input.image as never]?.name ?? '') : '';
  const [panel, ...morePanels] = panelNumbers(before, [
    ...(input.panelIds ?? []),
    ...(input.panelId ? [input.panelId] : []),
    ...(input.target ? [input.target] : []),
    ...(input.targets ?? []),
  ]);
  const panels = [panel, ...morePanels].join(', ');

  switch (method) {
    case 'updateSettings':
      return tr('Changed the page settings');
    case 'addChapter':
      return input.title ? tr('Added the chapter “{0}”', shorten(input.title)) : tr('Added a chapter');
    case 'addPages':
      return (input.count ?? 1) > 1 ? tr('Added {0} pages', input.count) : tr('Added a page');
    case 'removePages': {
      const ids = input.pageIds ?? [];
      return ids.length > 1
        ? tr('Deleted {0} pages', ids.length)
        : tr('Deleted page {0}', pageNumber(before, ids[0]!));
    }
    case 'applyPageSpec': {
      const count = after.pages[input.pageId!]?.layout.panels.length ?? 0;
      return count === 1
        ? tr('Made page {0} with one panel', page)
        : tr('Made page {0} with {1} panels', page, count);
    }
    case 'applyTemplate': {
      const ids = input.pageIds ?? [];
      const name = templateName(before, input.template ?? '');
      return ids.length > 1
        ? tr('Laid out {0} pages with “{1}”', ids.length, name)
        : tr('Laid out page {0} with “{1}”', pageNumber(after, ids[0]!), name);
    }
    case 'splitPanel':
      return input.ratios
        ? tr('Split panel {0} into {1}', panel, input.ratios.length)
        : tr('Split panel {0} at {1}%', panel, Math.round((input.ratio ?? 0.5) * 100));
    case 'addDivider':
      return tr('Drew a divider');
    case 'moveNode':
    case 'moveDivider':
      return tr('Moved a divider');
    case 'mergePanels':
      return tr('Merged panels {0}', panels);
    case 'removeDividers':
      return (input.dividerIds?.length ?? 1) > 1
        ? tr('Removed {0} dividers', input.dividerIds!.length)
        : tr('Removed a divider');
    case 'setGutter':
      return tr('Set the gutter to {0} mm', input.gutter);
    case 'updatePanels': {
      const onlyNotes = Object.keys(input).every((k) => k === 'panelIds' || k === 'notes');
      if (morePanels.length) return tr('Changed panels {0}', panels);
      return onlyNotes ? tr('Described panel {0}', panel) : tr('Styled panel {0}', panel);
    }
    case 'setPanelImage':
      return input.image === null
        ? tr('Took the image out of panel {0}', panel)
        : tr('Placed “{0}” in panel {1}', imageName, panel);
    case 'setImageFill':
      return imageName ? tr('Placed “{0}”', imageName) : tr('Adjusted an image');
    case 'addAdjustment':
    case 'removeAdjustments':
      return tr('Adjusted an image');
    case 'setFill':
      return panel === undefined
        ? tr('Changed a fill')
        : morePanels.length
          ? tr('Filled panels {0}', panels)
          : tr('Filled panel {0}', panel);
    case 'addText':
      return tr('Added the text “{0}”', shorten(input.text ?? ''));
    case 'addBalloon':
      return tr('Added the balloon “{0}”', shorten(input.text ?? ''));
    case 'addSfx':
      return tr('Added the sound effect “{0}”', shorten(input.text ?? ''));
    case 'addShape':
      return tr('Added a shape');
    case 'addImage':
      return tr('Placed “{0}”', imageName);
    case 'updateElement': {
      const text = elementText(after, input.elementId);
      return text ? tr('Edited “{0}”', text) : tr('Edited an element');
    }
    case 'removeElements': {
      const ids = input.elementIds ?? [];
      const text = ids.length === 1 ? elementText(before, ids[0]) : '';
      if (ids.length > 1) return tr('Deleted {0} elements', ids.length);
      return text ? tr('Deleted “{0}”', text) : tr('Deleted an element');
    }
    case 'groupElements':
      return tr('Grouped elements');
    case 'ungroupElements':
      return tr('Ungrouped elements');
    case 'setPageNotes':
      return tr('Wrote the notes of page {0}', page);
    case 'setPageTags':
      return tr('Tagged page {0}', page);
    case 'undo':
      return (input.steps ?? 1) > 1
        ? tr('Undid its last {0} changes', input.steps)
        : tr('Undid its last change');
    default:
      return tr('Changed the comic');
  }
}

/** What it is doing while it only looks. */
export function describeActivity(method: string): string {
  if (method === 'renderPagePreview') return tr('Looking at the page…');
  if (/^(get|list|find|describe)/.test(method)) return tr('Reading the comic…');
  return tr('Changing the comic…');
}
