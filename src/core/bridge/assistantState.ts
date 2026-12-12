/** What the assistant is told with each message about where the person is. */
import { describeElement, describeLayout, type ApiSelection } from '../api';
import { flattenElements, orderedPageIds, pageNumber, type Project } from '../model';

/** Long notes are cut here; getPage has them whole. */
const NOTES_LIMIT = 2000;
const cut = (text: string) => (text.length > NOTES_LIMIT ? `${text.slice(0, NOTES_LIMIT)}…` : text);

/** The page on screen with its panels and lettering, and what is selected. */
export function assistantState(project: Project, selection: ApiSelection) {
  const page = selection.pageId ? project.pages[selection.pageId] : undefined;
  const selected = page
    ? flattenElements(page.elements).filter((e) => selection.elementIds.includes(e.id))
    : [];
  return {
    comic: project.name,
    chapters: project.chapters.length,
    pages: orderedPageIds(project).length,
    readingDirection: project.settings.readingDirection,
    page: page
      ? {
          id: page.id,
          number: pageNumber(project, page.id),
          ...(page.title ? { title: page.title } : {}),
          ...(page.notes ? { notes: cut(page.notes) } : {}),
          // Corners and dividers are in describeLayout, for when they matter.
          panels: describeLayout(project, page.id).panels.map(({ polygon: _, ...panel }) => ({
            ...panel,
            ...(panel.notes ? { notes: cut(panel.notes) } : {}),
          })),
        }
      : null,
    selection: {
      panelIds: selection.panelIds,
      dividerIds: selection.dividerIds,
      elements: selected.map((e) => describeElement(project, e)),
    },
  };
}
