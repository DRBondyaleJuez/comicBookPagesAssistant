/** What a change touched on a page, to show the person where the agent worked. */
import { computePanels } from '../layout';
import type { ElementId, Page, PageId, PanelId, Project } from '../model';

export interface PageChange {
  pageId: PageId;
  /** Top-level elements that are new or different. */
  elementIds: ElementId[];
  /** Panels that are new or different, or that changed shape. */
  panelIds: PanelId[];
}

/** Each panel's shape and contents. Layout changes make new panel records even where nothing changed. */
function panelStates(project: Project, { layout }: Page): Map<PanelId, string> {
  const shapes = new Map(computePanels(layout, project.settings).map((s) => [s.id, s.polygon]));
  return new Map(
    layout.panels.map((p) => [p.id, JSON.stringify({ ...p, seed: null, shape: shapes.get(p.id) })]),
  );
}

function changedPanels(project: Project, previous: Project, page: Page, before?: Page): PanelId[] {
  if (page.layout === before?.layout && project.settings === previous.settings) return [];
  const old = before && panelStates(previous, before);
  return [...panelStates(project, page)].filter(([id, state]) => old?.get(id) !== state).map(([id]) => id);
}

/** The changed parts of each page, in the order given. Relies on unchanged parts staying the same objects. */
export function pageChanges(
  project: Project,
  previous: Project,
  pageIds: readonly PageId[] = Object.keys(project.pages) as PageId[],
): PageChange[] {
  return pageIds.flatMap((pageId) => {
    const page = project.pages[pageId];
    const before = previous.pages[pageId];
    if (!page || page === before) return [];
    const old = new Map(before?.elements.map((e) => [e.id, e]));
    return [
      {
        pageId,
        elementIds: page.elements.filter((e) => old.get(e.id) !== e).map((e) => e.id),
        panelIds: changedPanels(project, previous, page, before),
      },
    ];
  });
}
