/**
 * Reading order and word counts. Panels are read in rows across the page in
 * the reading direction; balloons and text inside a panel the same way.
 * A page's hand-made order overrides this for the items it lists.
 */
import { boundingBox, polygonContains } from '../geometry/vec';
import { computePanels, panelReadingOrder } from '../layout';
import {
  flattenElements,
  liveArea,
  type BalloonElement,
  type ElementId,
  type Page,
  type PanelId,
  type Point,
  type Project,
  type ProjectSettings,
  type Rect,
  type TextElement,
  type WordLimits,
} from '../model';

/** Balloons and text: what is read. SFX are sounds, not words to read. */
export type Lettering = BalloonElement | TextElement;

export function isLettering(e: { type: string }): e is Lettering {
  return e.type === 'balloon' || e.type === 'text';
}

/** Words in a text: runs of letters or digits (apostrophes and hyphens stay inside words). */
export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/** Items in hand-made order first (those that still exist), then the rest in automatic order. */
function mergeOrder<T>(auto: readonly T[], manual: readonly T[]): T[] {
  const present = new Set(auto);
  const listed = manual.filter((id) => present.has(id));
  const seen = new Set(listed);
  return [...listed, ...auto.filter((id) => !seen.has(id))];
}

const centerOf = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** Boxes in rows from the top, each row in the reading direction (like panels). */
function rowOrder<T extends { box: Rect }>(items: T[], direction: 'ltr' | 'rtl'): T[] {
  const sorted = [...items].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const rows: T[][] = [];
  for (const item of sorted) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && item.box.y < first.box.y + first.box.height / 2) row.push(item);
    else rows.push([item]);
  }
  const sign = direction === 'rtl' ? -1 : 1;
  return rows.flatMap((row) => row.sort((a, b) => sign * (centerOf(a.box).x - centerOf(b.box).x)));
}

export interface PanelReading {
  id: PanelId;
  /** 1-based position in reading order. */
  number: number;
  polygon: Point[];
  /** Balloons and text in this panel, in reading order. */
  lettering: ElementId[];
}

export interface PageReading {
  panels: PanelReading[];
  /** Every balloon and text in reading order (panel by panel unless reordered by hand). */
  lettering: ElementId[];
  /** Which panel each balloon or text belongs to (missing: not over a panel). */
  panelOf: Map<ElementId, PanelId>;
  /** The automatic orders, before hand-made changes. */
  autoPanels: PanelId[];
  autoLettering: ElementId[];
}

/** The page's panels and lettering in reading order. */
export function pageReading(page: Page, settings: ProjectSettings): PageReading {
  const shapes = computePanels(page.layout, settings);
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const autoPanels = panelReadingOrder(page.layout, liveArea(settings), settings.readingDirection).filter(
    (id) => byId.has(id),
  );
  const panelOrder = mergeOrder(autoPanels, page.readingOrder.panels);

  const items = flattenElements(page.elements)
    .filter(isLettering)
    .filter((e) => e.visible)
    .map((e) => ({ id: e.id, box: { x: e.x, y: e.y, width: e.width, height: e.height }, e }));
  const panelOf = new Map<ElementId, PanelId>();
  for (const { id, box, e } of items) {
    const attached = e.containerPanelId && byId.has(e.containerPanelId) ? e.containerPanelId : undefined;
    const c = centerOf(box);
    const under = attached ?? panelOrder.find((pid) => polygonContains(byId.get(pid)!.polygon, c));
    if (under) panelOf.set(id, under);
  }
  const inPanel = (pid: PanelId | undefined) =>
    rowOrder(
      items.filter((i) => panelOf.get(i.id) === pid),
      settings.readingDirection,
    ).map((i) => i.id);
  const autoLettering = [...panelOrder.flatMap((pid) => inPanel(pid)), ...inPanel(undefined)];
  const lettering = mergeOrder(autoLettering, page.readingOrder.lettering);

  const panels = panelOrder.map((id, i) => ({
    id,
    number: i + 1,
    polygon: byId.get(id)!.polygon,
    lettering: lettering.filter((eid) => panelOf.get(eid) === id),
  }));
  return { panels, lettering, panelOf, autoPanels, autoLettering };
}

/** Where to draw reading-order numbers: a panel's top corner on the reading side, a balloon's top-left. */
export function readingBadges(page: Page, settings: ProjectSettings) {
  const reading = pageReading(page, settings);
  const rtl = settings.readingDirection === 'rtl';
  const elements = new Map(flattenElements(page.elements).map((e) => [e.id, e]));
  return {
    panels: reading.panels.map((p) => {
      const b = boundingBox(p.polygon);
      return { id: p.id, label: String(p.number), at: { x: rtl ? b.x + b.width - 5 : b.x + 5, y: b.y + 5 } };
    }),
    lettering: reading.lettering.flatMap((id, i) => {
      const e = elements.get(id);
      return e ? [{ id, label: String(i + 1), at: { x: e.x, y: e.y } }] : [];
    }),
  };
}

export interface PageWords {
  total: number;
  /** Words per balloon or text. */
  items: Map<ElementId, number>;
  /** Words per panel. */
  panels: Map<PanelId, number>;
  /** Balloons and text over the limit. */
  overBalloons: ElementId[];
  overPage: boolean;
}

/** Word counts of a page, with what goes over the project's limits. */
export function pageWords(page: Page, settings: ProjectSettings, limits: WordLimits): PageWords {
  const reading = pageReading(page, settings);
  const items = new Map<ElementId, number>();
  const panels = new Map<PanelId, number>();
  let total = 0;
  for (const e of flattenElements(page.elements)) {
    if (!isLettering(e)) continue;
    const n = countWords(e.text);
    items.set(e.id, n);
    total += n;
    const pid = reading.panelOf.get(e.id);
    if (pid) panels.set(pid, (panels.get(pid) ?? 0) + n);
  }
  return {
    total,
    items,
    panels,
    overBalloons: [...items].filter(([, n]) => n > limits.balloon).map(([id]) => id),
    overPage: total > limits.page,
  };
}

/** Pages whose lettering goes over a limit, with their word totals. */
export function wordWarnings(project: Project): Map<Page['id'], PageWords> {
  const out = new Map<Page['id'], PageWords>();
  for (const page of Object.values(project.pages)) {
    const words = pageWords(page, project.settings, project.wordLimits);
    if (words.overPage || words.overBalloons.length) out.set(page.id, words);
  }
  return out;
}
