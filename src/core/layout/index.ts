import { liveArea, type LayoutGraph, type PanelId, type Point, type ProjectSettings } from '../model';

export interface PanelShape {
  id: PanelId;
  /** Closed polygon in page mm, clockwise. */
  polygon: Point[];
}

/**
 * Panel outlines for a page layout. Until the planar-graph engine lands
 * (ROADMAP 3.1), only layouts without dividers are supported: the single
 * panel covers the whole live area.
 */
export function computePanels(layout: LayoutGraph, settings: ProjectSettings): PanelShape[] {
  const [panel] = layout.panels;
  if (!panel || layout.edges.length > 0) return [];
  const r = liveArea(settings);
  return [
    {
      id: panel.id,
      polygon: [
        { x: r.x, y: r.y },
        { x: r.x + r.width, y: r.y },
        { x: r.x + r.width, y: r.y + r.height },
        { x: r.x, y: r.y + r.height },
      ],
    },
  ];
}

export function polygonPath(points: readonly Point[]): string {
  if (points.length === 0) return '';
  return `M${points.map((p) => `${round(p.x)} ${round(p.y)}`).join('L')}Z`;
}

const round = (v: number) => Math.round(v * 100) / 100;

export * from './adapt';
