/** Finds what an id points at. Ids are unique in a project, so callers never have to say which page. */
import type { FillTarget } from '../commands';
import {
  findElement,
  type Element,
  type ElementId,
  type ImageTarget,
  type LayoutTemplate,
  type Page,
  type PageId,
  type PanelId,
  type Project,
} from '../model';
import { builtinTemplates } from '../layout';
import { ApiError } from './errors';

export function requirePage(project: Project, id: PageId): Page {
  const page = project.pages[id];
  if (!page) {
    throw new ApiError('not-found', `Page ${id} does not exist`, 'getProject lists the pages and their ids.');
  }
  return page;
}

function pageWith(project: Project, what: string, id: string, has: (page: Page) => boolean): PageId {
  for (const page of Object.values(project.pages)) if (has(page)) return page.id;
  throw new ApiError(
    'not-found',
    `${what} ${id} does not exist`,
    'Ids change when a layout is replaced; call describeLayout or getPage again.',
  );
}

export const pageOfPanel = (project: Project, id: PanelId) =>
  pageWith(project, 'Panel', id, (p) => p.layout.panels.some((x) => x.id === id));
export const pageOfNode = (project: Project, id: string) =>
  pageWith(project, 'Node', id, (p) => p.layout.nodes.some((x) => x.id === id));
export const pageOfDivider = (project: Project, id: string) =>
  pageWith(project, 'Divider', id, (p) => p.layout.edges.some((x) => x.id === id));
export const pageOfElement = (project: Project, id: string) =>
  pageWith(project, 'Element', id, (p) => !!findElement(p.elements, id));

/** The page all these ids are on; they must share one. */
export function samePage<T extends string>(
  project: Project,
  ids: readonly T[],
  pageOf: (project: Project, id: T) => PageId,
): PageId {
  const pages = new Set(ids.map((id) => pageOf(project, id)));
  if (pages.size > 1) throw new ApiError('different-pages', 'These are not all on the same page');
  return [...pages][0]!;
}

export function elementById(project: Project, id: ElementId): { pageId: PageId; element: Element } {
  const pageId = pageOfElement(project, id);
  return { pageId, element: findElement(project.pages[pageId]!.elements, id)!.element };
}

/** A panel, an element or (for its background) a page, from its id alone. */
export function fillTargetOf(project: Project, id: string): { pageId: PageId; target: FillTarget } {
  if (id.startsWith('pnl_')) {
    return {
      pageId: pageOfPanel(project, id as PanelId),
      target: { kind: 'panel', id: id as PanelId },
    };
  }
  if (id.startsWith('pg_')) {
    return { pageId: requirePage(project, id as PageId).id, target: { kind: 'background' } };
  }
  return { pageId: pageOfElement(project, id), target: { kind: 'element', id: id as ElementId } };
}

/** Something that shows an image in a frame: a panel, a shape, a floating image or a page's background. */
export function imageTargetOf(project: Project, id: string): { pageId: PageId; target: ImageTarget } {
  const { pageId, target } = fillTargetOf(project, id);
  if (target.kind !== 'element') return { pageId, target };
  const { type } = elementById(project, target.id).element;
  if (type !== 'shape' && type !== 'image') {
    throw new ApiError(
      'not-image-frame',
      `Element ${id} is a ${type}; it cannot hold a framed image`,
      'Use a panel, a shape, an image element or a page.',
    );
  }
  return { pageId, target: { kind: type, id: target.id } };
}

/** A template by id, by its short id ("grid-2x3") or by name. */
export function resolveTemplate(project: Project, ref: string): LayoutTemplate {
  const all = [...builtinTemplates(), ...project.templates];
  const wanted = ref.trim().toLowerCase();
  const found =
    all.find((t) => t.id === ref) ??
    all.find((t) => t.id.toLowerCase() === `tpl_builtin-${wanted}`) ??
    all.find((t) => t.name.toLowerCase() === wanted);
  if (found) return found;
  throw new ApiError(
    'not-found',
    `There is no template called "${ref}"`,
    'listTemplates shows every template.',
  );
}
