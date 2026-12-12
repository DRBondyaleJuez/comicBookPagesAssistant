/** Compact, readable descriptions of pages, layouts and elements for scripts and agents. */
import { computeLayout, computePanels } from '../layout';
import { boundingBox, polygonArea } from '../geometry/vec';
import { pageReading, pageWords, countWords } from '../lettering';
import {
  flattenElements,
  getChapterOfPage,
  liveArea,
  pageNumber,
  type Element,
  type Fill,
  type Page,
  type PageId,
  type PanelId,
  type Point,
  type Project,
  type Rect,
  type SfxFill,
} from '../model';
import { requirePage } from './resolve';

/** mm to a hundredth: enough for layout, short to read. */
export const round = (v: number) => Math.round(v * 100) / 100 + 0;
const point = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });
export const roundRect = (r: Rect): Rect => ({
  x: round(r.x),
  y: round(r.y),
  width: round(r.width),
  height: round(r.height),
});

/** A fill in one line: "none", "#ff0000", "linear gradient", "image “City”". */
export function fillText(project: Project, fill: Fill | SfxFill): string {
  switch (fill.type) {
    case 'none':
      return 'none';
    case 'color':
      return fill.color;
    case 'gradient':
      return `${fill.kind} gradient`;
    case 'tone':
      return `${fill.tone.pattern} screentone`;
    case 'pattern':
      return `image pattern “${project.assets[fill.assetId]?.name ?? fill.assetId}”`;
    case 'image':
      return `image “${project.assets[fill.image.assetId]?.name ?? fill.image.assetId}”`;
  }
}

/** An element without its styling. `panelId` is the panel it is read in. */
export function describeElement(project: Project, e: Element, panelId?: PanelId) {
  const base = {
    id: e.id,
    type: e.type,
    ...(e.name ? { name: e.name } : {}),
    ...roundRect(e),
    ...(e.rotation ? { rotation: round(e.rotation) } : {}),
    ...(e.opacity < 1 ? { opacity: round(e.opacity) } : {}),
    ...(e.visible ? {} : { visible: false }),
    ...(e.locked ? { locked: true } : {}),
    ...(e.zLayer === 'below' ? { zLayer: e.zLayer } : {}),
    ...(panelId ? { panelId } : {}),
  };
  switch (e.type) {
    case 'balloon':
      return {
        ...base,
        kind: e.kind,
        text: e.text,
        words: countWords(e.text),
        ...(e.speaker ? { speaker: e.speaker } : {}),
        containment: e.containment,
        tailTips: e.tails.map((t) => point(t.tip)),
        ...(e.link ? { linkedTo: e.link.to } : {}),
      };
    case 'text':
      return { ...base, text: e.text, words: countWords(e.text), containment: e.containment };
    case 'sfx':
      return { ...base, text: e.text, fill: fillText(project, e.fill) };
    case 'shape':
      return {
        ...base,
        shape: e.shape,
        fill: fillText(project, e.fill),
        ...(e.actsAsPanel ? { actsAsPanel: true } : {}),
      };
    case 'image':
      return { ...base, assetId: e.image.assetId };
    case 'fx':
      return { ...base, effect: e.effect.kind };
    case 'group':
      return { ...base, children: e.children.map((c) => c.id) };
  }
}
export type ElementDescription = ReturnType<typeof describeElement>;

/** A page's panels in reading order, with what they hold, and the dividers between them. */
export function describeLayout(project: Project, pageId: PageId) {
  const page = requirePage(project, pageId);
  const { settings } = project;
  const reading = pageReading(page, settings);
  const shapes = new Map(computePanels(page.layout, settings).map((p) => [p.id, p]));
  const elements = new Map(flattenElements(page.elements).map((e) => [e.id, e]));
  const trimArea = settings.width * settings.height;
  const { positions } = computeLayout(page.layout, liveArea(settings));
  return {
    pageId,
    page: pageNumber(project, pageId),
    units: 'mm' as const,
    readingDirection: settings.readingDirection,
    trim: { width: round(settings.width), height: round(settings.height) },
    liveArea: roundRect(liveArea(settings)),
    gutter: round(page.layout.gutter),
    /** In reading order. */
    panels: reading.panels.map((r) => {
      const panel = page.layout.panels.find((p) => p.id === r.id)!;
      const polygon = shapes.get(r.id)!.polygon;
      return {
        id: r.id,
        number: r.number,
        bounds: roundRect(boundingBox(polygon)),
        /** Corners, clockwise, after gutters. */
        polygon: polygon.map(point),
        shareOfPage: Math.round((polygonArea(polygon) / trimArea) * 100) / 100,
        fill: fillText(project, panel.fill),
        ...(panel.notes ? { notes: panel.notes } : {}),
        lettering: r.lettering.map((id) => {
          const e = elements.get(id)!;
          return {
            id,
            type: e.type,
            ...(e.type === 'balloon' ? { kind: e.kind, ...(e.speaker ? { speaker: e.speaker } : {}) } : {}),
            text: 'text' in e ? e.text : '',
          };
        }),
      };
    }),
    dividers: page.layout.edges.map((e) => ({
      id: e.id,
      from: { nodeId: e.a, ...point(positions.get(e.a)!) },
      to: { nodeId: e.b, ...point(positions.get(e.b)!) },
      gutter: round(e.gutter ?? page.layout.gutter),
    })),
  };
}
export type LayoutDescription = ReturnType<typeof describeLayout>;

/** Just enough to see a layout change: each panel's id, number and bounds, in reading order. */
export function panelList(project: Project, pageId: PageId) {
  return describeLayout(project, pageId).panels.map(({ id, number, bounds }) => ({ id, number, bounds }));
}

export function describePage(project: Project, page: Page) {
  const { settings } = project;
  const reading = pageReading(page, settings);
  const chapter = getChapterOfPage(project, page.id);
  const layout = describeLayout(project, page.id);
  return {
    id: page.id,
    number: pageNumber(project, page.id),
    chapterId: chapter?.id ?? null,
    chapter: chapter?.title ?? '',
    title: page.title,
    status: page.status,
    notes: page.notes,
    tags: page.tags,
    background: fillText(project, page.background),
    words: pageWords(page, settings, project.wordLimits).total,
    layout,
    /** Bottom to top. Children of groups follow their group. */
    elements: flattenElements(page.elements).map((e) =>
      describeElement(project, e, reading.panelOf.get(e.id)),
    ),
  };
}

export function outline(project: Project) {
  const { settings } = project;
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    pageSize: { width: round(settings.width), height: round(settings.height), units: 'mm' as const },
    readingDirection: settings.readingDirection,
    images: Object.keys(project.assets).length,
    chapters: project.chapters.map((c) => ({
      id: c.id,
      title: c.title,
      ...(c.synopsis ? { synopsis: c.synopsis } : {}),
      pages: c.pageIds.map((id) => {
        const page = project.pages[id]!;
        const all = flattenElements(page.elements);
        return {
          id,
          number: pageNumber(project, id),
          ...(page.title ? { title: page.title } : {}),
          status: page.status,
          panels: page.layout.panels.length,
          balloons: all.filter((e) => e.type === 'balloon').length,
          words: pageWords(page, settings, project.wordLimits).total,
        };
      }),
    })),
  };
}
