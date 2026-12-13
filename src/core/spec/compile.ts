/** Page spec → layout and elements. */
import { CommandError } from '../commands/types';
import {
  computeLayout,
  computePanels,
  findTemplate,
  instantiateLayout,
  panelBorderSides,
  panelReadingOrder,
} from '../layout';
import { buildBalloon, buildSfx, buildText, type LetteringSite } from '../lettering';
import {
  createImageFill,
  liveArea,
  type AssetId,
  type Element,
  type ElementId,
  type LayoutGraph,
  type Page,
  type Panel,
  type PanelId,
  type Project,
  type Rect,
} from '../model';
import { dividersLayout, rowsLayout } from './layout';
import { letteringByPanel, type SpecElement } from './lettering';
import type { ParsedPageSpec, SpecLettering, SpecPanel } from './schema';

export interface CompiledPage {
  layout: LayoutGraph;
  /** Everything on the page: what it had and the spec leaves alone, then the new lettering. */
  elements: Element[];
  /** The panels in reading order. */
  panelIds: PanelId[];
  /** The elements the spec added. */
  created: ElementId[];
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The spec's layout on this page, and whether panel looks come with it (from a template). */
function layoutOf(
  spec: ParsedPageSpec,
  project: Project,
  page: Page,
): { layout: LayoutGraph; styled: boolean } {
  const { settings } = project;
  const live = liveArea(settings);
  const gutter = spec.gutter ?? page.layout.gutter;
  if (spec.template !== undefined) {
    const template = findTemplate(project.templates, spec.template);
    if (!template) {
      throw new CommandError('not-found', `There is no template called "${spec.template}"`);
    }
    return { layout: instantiateLayout(template.layout, live, gutter), styled: true };
  }
  if (spec.rows || spec.dividers) {
    const drawn = spec.rows
      ? rowsLayout(spec.rows, settings.readingDirection)
      : dividersLayout(spec.dividers!, gutter);
    return { layout: instantiateLayout(drawn, live, gutter), styled: false };
  }
  return { layout: { ...copy(page.layout), gutter }, styled: false };
}

/** Panels keep what the one in their place had, except what the spec says. */
function fillPanel(
  panel: Panel,
  before: Panel | undefined,
  content: SpecPanel | undefined,
  styled: boolean,
  image: (source: string) => AssetId,
) {
  if (before && before !== panel) {
    const from = copy(before);
    if (!styled) {
      const { border, borderEffect, cornerRadius, shadow, extent, fill } = from;
      Object.assign(panel, { border, borderEffect, cornerRadius, shadow, extent, fill });
    } else if (from.fill.type === 'image') panel.fill = from.fill;
    panel.notes = from.notes;
  }
  if (content?.description !== undefined) panel.notes = content.description;
  if (content?.image === null) {
    if (panel.fill.type === 'image') panel.fill = { type: 'none' };
  } else if (content?.image !== undefined) {
    const id = image(content.image);
    // The same image keeps its framing.
    if (panel.fill.type !== 'image' || panel.fill.image.assetId !== id)
      panel.fill = { type: 'image', image: createImageFill(id) };
  }
}

const IN_ORDER = 'Panels are numbered in reading order, from 1.';

function bleedOut(layout: LayoutGraph, live: Rect, order: readonly PanelId[], which: boolean | number[]) {
  if (Array.isArray(which)) {
    const wrong = which.find((n) => n > order.length);
    if (wrong !== undefined) {
      throw new CommandError(
        'too-many-panels',
        `bleedPanels names panel ${wrong}, but the page has only ${order.length}`,
        IN_ORDER,
      );
    }
  }
  const shapes = new Map(computeLayout(layout, live).panels.map((s) => [s.id, s.face]));
  order.forEach((id, i) => {
    const panel = layout.panels.find((p) => p.id === id)!;
    const bleeds = Array.isArray(which) ? which.includes(i + 1) : which;
    for (const side of panelBorderSides(shapes.get(id) ?? [], live)) {
      panel.extent[side] = bleeds ? 'bleed' : 'live';
    }
  });
}

function build(project: Project, site: LetteringSite, item: SpecLettering): SpecElement {
  const { kind, ...rest } = item;
  if (kind === 'sfx') return buildSfx(project, site, rest);
  if (kind === 'text') return buildText(project, site, rest);
  return buildBalloon(project, site, { ...rest, kind });
}

/**
 * What `page` becomes with the spec: its layout and all its elements. Nothing
 * is changed here. `image` turns an image's address into an id of the library.
 */
export function compilePageSpec(
  spec: ParsedPageSpec,
  project: Project,
  page: Page,
  image: (source: string) => AssetId = (source) => source as AssetId,
): CompiledPage {
  const { settings } = project;
  const live = liveArea(settings);
  const contents: SpecPanel[] = spec.rows?.flatMap((r) => r.panels) ?? spec.panels ?? [];
  const { layout, styled } = layoutOf(spec, project, page);
  const order = panelReadingOrder(layout, live, settings.readingDirection);
  if (contents.length > order.length) {
    throw new CommandError(
      'too-many-panels',
      `The spec describes ${contents.length} panels, but the page has only ${order.length}`,
      IN_ORDER,
    );
  }

  const before = panelReadingOrder(page.layout, live, settings.readingDirection);
  const moved = new Map<PanelId, PanelId>();
  order.forEach((id, i) => {
    const old = page.layout.panels.find((p) => p.id === before[i]);
    const panel = layout.panels.find((p) => p.id === id)!;
    if (old) moved.set(old.id, id);
    fillPanel(panel, old, contents[i], styled, image);
  });
  if (spec.bleedPanels !== undefined) bleedOut(layout, live, order, spec.bleedPanels);

  // Panels that list their lettering replace it; the rest keep theirs.
  const had = letteringByPanel(page, settings);
  const replaced = new Set<ElementId>(
    order.flatMap((_, i) => (contents[i]?.balloons ? (had.get(before[i]!) ?? []).map((e) => e.id) : [])),
  );
  const elements = copy(page.elements.filter((e) => !replaced.has(e.id)));
  const relink = (list: Element[]) => {
    for (const e of list) {
      if (e.type === 'group') relink(e.children);
      else if ((e.type === 'balloon' || e.type === 'text') && e.containerPanelId)
        e.containerPanelId = moved.get(e.containerPanelId) ?? e.containerPanelId;
      else if (e.type === 'fx' && e.clipPanelId) e.clipPanelId = moved.get(e.clipPanelId) ?? e.clipPanelId;
    }
  };
  relink(elements);

  const shapes = new Map(computePanels(layout, settings).map((s) => [s.id, s.polygon]));
  const kept = letteringByPanel({ layout, elements }, settings);
  const created: ElementId[] = [];
  order.forEach((id, i) => {
    const taken: Rect[] = [...(kept.get(id) ?? [])];
    for (const item of contents[i]?.balloons ?? []) {
      const e = build(project, { polygon: shapes.get(id) ?? null, taken }, item);
      taken.push(e);
      elements.push(e);
      created.push(e.id);
    }
  });
  return { layout, elements, panelIds: order, created };
}
