import { tx } from '@ui/i18n';
import type { PlaceTarget } from '@core/commands';
import type { Element, ElementId, Fill, Page, Panel, ZLayer } from '@core/model';

export type LayerSection = 'above' | 'panels' | 'below' | 'background';

export const SECTION_LABELS: Record<LayerSection, string> = {
  above: 'Above panels',
  panels: 'Panels',
  below: 'Below panels',
  background: 'Background',
};

export type LayerRow =
  | { kind: 'section'; key: string; section: LayerSection; count: number; collapsed: boolean }
  | {
      kind: 'element';
      key: string;
      element: Element;
      depth: number;
      parentId: ElementId | null;
      zLayer: ZLayer;
      /** Shown dimmed: hidden itself or inside a hidden group. */
      hidden: boolean;
      expanded: boolean;
    }
  | { kind: 'panel'; key: string; panel: Panel; index: number }
  | { kind: 'background'; key: string; fill: Fill };

const SHAPE_NAMES = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  star: 'Star',
  path: 'Path',
} as const;

/** The name shown for an element: its own, or one made from its type and content. */
export function elementLabel(e: Element): string {
  if (e.name.trim()) return e.name;
  switch (e.type) {
    case 'shape':
      return tx(SHAPE_NAMES[e.shape]);
    case 'image':
      return tx('Image');
    case 'group':
      return tx('Group');
    case 'fx':
      return tx(
        e.effect.kind === 'focus'
          ? 'Focus lines'
          : e.effect.kind === 'speed'
            ? 'Speed lines'
            : 'Paper texture',
      );
    case 'text':
    case 'balloon':
    case 'sfx': {
      const text = e.text.replace(/\s+/g, ' ').trim();
      if (!text) return tx(e.type === 'text' ? 'Text' : e.type === 'sfx' ? 'SFX' : 'Balloon');
      return text.length > 28 ? `${text.slice(0, 27)}…` : text;
    }
  }
}

/** Ids of the groups that contain `id`, outermost first. */
export function ancestorsOf(elements: readonly Element[], id: ElementId): ElementId[] {
  for (const e of elements) {
    if (e.id === id) return [];
    if (e.type === 'group') {
      const inner = ancestorsOf(e.children, id);
      if (inner.length || e.children.some((c) => c.id === id)) return [e.id, ...inner];
    }
  }
  return [];
}

/**
 * The rows of the layers list, top of the stack first: elements above the
 * panels, the panels, elements below the panels, then the page background.
 */
export function layerRows(
  page: Page,
  expanded: ReadonlySet<ElementId>,
  collapsed: ReadonlySet<LayerSection> = new Set(),
): LayerRow[] {
  const rows: LayerRow[] = [];
  const addElements = (
    list: readonly Element[],
    depth: number,
    parentId: ElementId | null,
    zLayer: ZLayer,
    hiddenParent: boolean,
  ) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const element = list[i]!;
      const hidden = hiddenParent || !element.visible;
      const open = element.type === 'group' && expanded.has(element.id);
      rows.push({
        kind: 'element',
        key: element.id,
        element,
        depth,
        parentId,
        zLayer,
        hidden,
        expanded: open,
      });
      if (open && element.type === 'group')
        addElements(element.children, depth + 1, element.id, zLayer, hidden);
    }
  };
  // Balloons and text kept in or clipped by a panel are listed under that panel.
  const panelIds = new Set(page.layout.panels.map((p) => p.id));
  const attachedTo = (e: Element) =>
    (e.type === 'balloon' || e.type === 'text') &&
    e.containment !== 'float' &&
    e.containerPanelId &&
    panelIds.has(e.containerPanelId)
      ? e.containerPanelId
      : null;
  for (const section of ['above', 'panels', 'below', 'background'] as const) {
    const top =
      section === 'above' || section === 'below'
        ? page.elements.filter((e) => e.zLayer === section && !attachedTo(e))
        : [];
    const count =
      section === 'panels' ? page.layout.panels.length : section === 'background' ? 1 : top.length;
    const isCollapsed = collapsed.has(section);
    if (section !== 'background') {
      rows.push({ kind: 'section', key: `section:${section}`, section, count, collapsed: isCollapsed });
    }
    if (isCollapsed) continue;
    if (section === 'above' || section === 'below') addElements(top, 1, null, section, false);
    else if (section === 'panels') {
      page.layout.panels.forEach((panel, index) => {
        rows.push({ kind: 'panel', key: panel.id, panel, index });
        for (let i = page.elements.length - 1; i >= 0; i--) {
          const element = page.elements[i]!;
          if (attachedTo(element) !== panel.id) continue;
          rows.push({
            kind: 'element',
            key: element.id,
            element,
            depth: 2,
            parentId: null,
            zLayer: element.zLayer,
            hidden: !element.visible,
            expanded: false,
          });
        }
      });
    } else rows.push({ kind: 'background', key: 'background', fill: page.background });
  }
  return rows;
}

/** Where a drop on a row lands. `fraction` is the pointer's position down the row (0..1). */
export type DropPosition = 'before' | 'after' | 'inside';

export function dropPosition(row: LayerRow, fraction: number): DropPosition | null {
  if (row.kind === 'section') return row.section === 'above' || row.section === 'below' ? 'inside' : null;
  if (row.kind !== 'element') return null;
  if (row.element.type === 'group') return fraction < 0.25 ? 'before' : fraction > 0.75 ? 'after' : 'inside';
  return fraction < 0.5 ? 'before' : 'after';
}

/**
 * The element.place target for a drop. Rows are listed top of the stack first,
 * so dropping "before" (visually above) a row puts the items above it.
 */
export function dropTarget(
  row: LayerRow,
  position: DropPosition,
  dragged: readonly ElementId[],
): PlaceTarget | null {
  if (row.kind === 'section') {
    if (row.section !== 'above' && row.section !== 'below') return null;
    return { groupId: null, zLayer: row.section };
  }
  if (row.kind !== 'element' || dragged.includes(row.element.id)) return null;
  if (position === 'inside') {
    if (row.element.type !== 'group') return null;
    return { groupId: row.element.id };
  }
  // An expanded group's "after" edge sits above its first child: land on top inside it.
  if (position === 'after' && row.expanded && row.element.type === 'group')
    return { groupId: row.element.id };
  return {
    groupId: row.parentId,
    anchor: { id: row.element.id, side: position === 'before' ? 'above' : 'below' },
  };
}
