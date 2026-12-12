import { pageReading } from '@core/lettering';
import type { EdgeId, Element, ElementId, Page, PanelId, ProjectSettings } from '@core/model';

/** Something on the page that Tab can select. */
export type CanvasObject =
  | { kind: 'panel'; id: PanelId; number: number }
  | { kind: 'element'; id: ElementId; element: Element }
  | { kind: 'divider'; id: EdgeId; number: number };

/**
 * What Tab goes through on the canvas: panels in reading order, elements from
 * back to front, then dividers. Inside a group, only its children.
 */
export function canvasObjects(
  page: Page,
  settings: ProjectSettings,
  isolated: Element | null = null,
): CanvasObject[] {
  const pick = (list: readonly Element[]) =>
    list
      .filter((e) => e.visible && !e.locked)
      .map((e): CanvasObject => ({ kind: 'element', id: e.id, element: e }));
  if (isolated?.type === 'group') return pick(isolated.children);
  return [
    ...pageReading(page, settings).panels.map((p): CanvasObject => ({
      kind: 'panel',
      id: p.id as PanelId,
      number: p.number,
    })),
    ...pick(page.elements.filter((e) => e.zLayer === 'below')),
    ...pick(page.elements.filter((e) => e.zLayer !== 'below')),
    ...page.layout.edges.map((e, i): CanvasObject => ({ kind: 'divider', id: e.id, number: i + 1 })),
  ];
}

/** The object after (or before) the selected one; null past either end, so Tab can leave the canvas. */
export function nextObject(
  objects: readonly CanvasObject[],
  selected: string | null,
  back: boolean,
): CanvasObject | null {
  const i = selected ? objects.findIndex((o) => o.id === selected) : -1;
  if (i < 0) return (back ? objects.at(-1) : objects[0]) ?? null;
  return objects[i + (back ? -1 : 1)] ?? null;
}
