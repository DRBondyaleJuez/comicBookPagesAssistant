import { polygonContains } from '../geometry/vec';
import { computePanels } from '../layout';
import { isLettering } from '../lettering';
import type { Element, Page, PanelId, ProjectSettings, SfxElement } from '../model';
import type { Lettering } from '../lettering';

export type SpecElement = Lettering | SfxElement;

const isSpecElement = (e: Element): e is SpecElement => isLettering(e) || e.type === 'sfx';

/** The balloons, text and sound effects a spec speaks for: those over a panel and not in a group. */
export function letteringByPanel(
  page: Pick<Page, 'layout' | 'elements'>,
  settings: ProjectSettings,
): Map<PanelId, SpecElement[]> {
  const shapes = computePanels(page.layout, settings);
  const out = new Map<PanelId, SpecElement[]>();
  for (const e of page.elements) {
    if (!isSpecElement(e)) continue;
    const center = { x: e.x + e.width / 2, y: e.y + e.height / 2 };
    const at =
      shapes.find((s) => polygonContains(s.polygon, center)) ??
      shapes.find((s) => polygonContains(s.face, center));
    if (at) out.set(at.id, [...(out.get(at.id) ?? []), e]);
  }
  return out;
}
