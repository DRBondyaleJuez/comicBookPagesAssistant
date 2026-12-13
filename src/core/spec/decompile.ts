/** Page → spec: a short way to read a page, and to change it and apply it again. */
import { computeLayout, panelBorderSides, panelReadingOrder } from '../layout';
import { letteringArea, pageReading, type PanelPosition } from '../lettering';
import { computePanels } from '../layout';
import { liveArea, type Page, type PanelId, type Point, type Project } from '../model';
import { layoutDividers, layoutRows } from './layout';
import { letteringByPanel, type SpecElement } from './lettering';
import type { PageSpec } from './schema';

type Contents = NonNullable<PageSpec['panels']>[number];
type Balloon = NonNullable<Contents['balloons']>[number];

/** The named position nearest to where a box is in its panel. */
function positionOf(polygon: readonly Point[], e: SpecElement): PanelPosition {
  const area = letteringArea(polygon);
  const third = (at: number, start: number, size: number, box: number) => {
    const free = size - box;
    const f = free > 0.5 ? (at - start) / free : 0.5;
    return f < 0.25 ? 0 : f > 0.75 ? 2 : 1;
  };
  const x = ['left', '', 'right'][third(e.x, area.x, area.width, e.width)];
  const y = ['top', '', 'bottom'][third(e.y, area.y, area.height, e.height)];
  return ([y, x].filter(Boolean).join('-') || 'center') as PanelPosition;
}

function describeLettering(e: SpecElement, polygon: readonly Point[], used: Set<PanelPosition>): Balloon {
  const position = positionOf(polygon, e);
  // A second one in the same place finds its own spot.
  const free = !used.has(position);
  used.add(position);
  return {
    ...(e.type === 'balloon' ? { kind: e.kind } : { kind: e.type }),
    text: e.text,
    ...(e.type === 'balloon' && e.speaker ? { speaker: e.speaker } : {}),
    ...(e.type !== 'sfx' ? { containment: e.containment } : {}),
    ...(free ? { position } : {}),
  };
}

/** The spec that makes this page again, apart from styling and exact places of lettering. */
export function decompilePage(page: Page, project: Pick<Project, 'settings'>): PageSpec {
  const { settings } = project;
  const live = liveArea(settings);
  const { layout } = page;
  const order = panelReadingOrder(layout, live, settings.readingDirection);
  const polygons = new Map(computePanels(layout, settings).map((s) => [s.id, s.polygon]));
  const faces = new Map(computeLayout(layout, live).panels.map((s) => [s.id, s.face]));
  const lettering = letteringByPanel(page, settings);
  const readAt = new Map(pageReading(page, settings).lettering.map((id, i) => [id, i]));
  const rank = (e: SpecElement) => readAt.get(e.id) ?? Infinity;

  const contents = (id: PanelId): Contents => {
    const panel = layout.panels.find((p) => p.id === id)!;
    const items = (lettering.get(id) ?? []).filter((e) => e.text);
    const used = new Set<PanelPosition>();
    return {
      ...(panel.notes ? { description: panel.notes } : {}),
      ...(panel.fill.type === 'image' ? { image: panel.fill.image.assetId } : {}),
      ...(items.length
        ? {
            balloons: items
              .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)))
              .map((e) => describeLettering(e, polygons.get(id)!, used)),
          }
        : {}),
    };
  };
  const panels = order.map(contents);

  const outer = order.map((id) => ({
    panel: layout.panels.find((p) => p.id === id)!,
    sides: panelBorderSides(faces.get(id) ?? [], live),
  }));
  const bleeds = outer.map(
    ({ panel, sides }) => sides.length > 0 && sides.every((s) => panel.extent[s] === 'bleed'),
  );
  const all = outer.every(({ sides }, i) => bleeds[i] || !sides.length);
  const common = {
    gutter: Math.round(layout.gutter * 100) / 100,
    ...(bleeds.includes(true)
      ? { bleedPanels: all ? true : bleeds.flatMap((b, i) => (b ? [i + 1] : [])) }
      : {}),
  };

  const rows = layoutRows(layout, live, settings.readingDirection);
  if (rows) {
    let next = 0;
    return {
      rows: rows.map(({ height, widths }) => ({
        ...(rows.length > 1 ? { height } : {}),
        panels: widths.map((width) => ({ ...(widths.length > 1 ? { width } : {}), ...panels[next++]! })),
      })),
      ...common,
    };
  }
  const told = panels.findLastIndex((p) => Object.keys(p).length > 0);
  return {
    dividers: layoutDividers(layout, live),
    ...(told >= 0 ? { panels: panels.slice(0, told + 1) } : {}),
    ...common,
  };
}
