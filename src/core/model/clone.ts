import { newId } from './ids';
import type { EdgeId, ElementId, NodeId, PanelId } from './ids';
import type { Adjustment, Element, Fill, ImageFill, LayoutGraph, Page } from './schema';

function cloneAdjustments(list: Adjustment[]): Adjustment[] {
  return list.map((a) => ({ ...structuredClone(a), id: newId('adjustment') }));
}

function cloneImage(image: ImageFill): ImageFill {
  return { ...structuredClone(image), adjustments: cloneAdjustments(image.adjustments) };
}

function cloneFill(fill: Fill): Fill {
  return fill.type === 'image' ? { type: 'image', image: cloneImage(fill.image) } : structuredClone(fill);
}

export interface LayoutIdMap {
  panels: Map<PanelId, PanelId>;
  nodes: Map<NodeId, NodeId>;
  edges: Map<EdgeId, EdgeId>;
}

/** Deep-copies a layout with fresh ids, keeping every internal reference consistent. */
export function cloneLayoutWithNewIds(layout: LayoutGraph): { layout: LayoutGraph; ids: LayoutIdMap } {
  const ids: LayoutIdMap = { panels: new Map(), nodes: new Map(), edges: new Map() };
  for (const n of layout.nodes) ids.nodes.set(n.id, newId('node'));
  for (const e of layout.edges) ids.edges.set(e.id, newId('edge'));
  for (const p of layout.panels) ids.panels.set(p.id, newId('panel'));

  const node = (id: NodeId) => ids.nodes.get(id) ?? id;
  const edge = (id: EdgeId) => ids.edges.get(id) ?? id;

  return {
    ids,
    layout: {
      gutter: layout.gutter,
      nodes: layout.nodes.map((n) => ({
        ...structuredClone(n),
        id: node(n.id),
        constraint:
          n.constraint.type === 'edge'
            ? { ...n.constraint, edgeId: edge(n.constraint.edgeId) }
            : { ...n.constraint },
      })),
      edges: layout.edges.map((e) => ({ ...e, id: edge(e.id), a: node(e.a), b: node(e.b) })),
      panels: layout.panels.map((p) => ({
        ...structuredClone(p),
        id: ids.panels.get(p.id) ?? p.id,
        fill: cloneFill(p.fill),
      })),
    },
  };
}

/**
 * Deep-copies elements with fresh ids; balloon and text panel references are
 * remapped with `panelIds`. Old → new element ids are added to `elementIds`.
 */
export function cloneElementsWithNewIds(
  elements: Element[],
  panelIds = new Map<PanelId, PanelId>(),
  elementIds = new Map<ElementId, ElementId>(),
): Element[] {
  return elements.map((el): Element => {
    const copy = structuredClone(el);
    copy.id = newId('element');
    elementIds.set(el.id, copy.id);
    switch (copy.type) {
      case 'group':
        copy.children = cloneElementsWithNewIds(el.type === 'group' ? el.children : [], panelIds, elementIds);
        break;
      case 'image':
        copy.image = cloneImage(copy.image);
        break;
      case 'shape':
        copy.fill = cloneFill(copy.fill);
        break;
      case 'balloon':
      case 'text':
        copy.fill = cloneFill(copy.fill);
        if (copy.containerPanelId)
          copy.containerPanelId = panelIds.get(copy.containerPanelId) ?? copy.containerPanelId;
        break;
      case 'sfx':
        break;
      case 'fx':
        if (copy.clipPanelId) copy.clipPanelId = panelIds.get(copy.clipPanelId) ?? copy.clipPanelId;
        break;
    }
    return copy;
  });
}

/** A copy of a page with fresh ids for the page and everything on it. */
export function clonePageWithNewIds(page: Page): Page {
  const { layout, ids } = cloneLayoutWithNewIds(page.layout);
  const elementIds = new Map<ElementId, ElementId>();
  const elements = cloneElementsWithNewIds(page.elements, ids.panels, elementIds);
  const remap = <T>(list: readonly T[], map: Map<T, T>) => list.flatMap((id) => map.get(id) ?? []);
  return {
    ...structuredClone(page),
    id: newId('page'),
    background: cloneFill(page.background),
    layout,
    elements,
    readingOrder: {
      panels: remap(page.readingOrder.panels, ids.panels),
      lettering: remap(page.readingOrder.lettering, elementIds),
    },
  };
}
