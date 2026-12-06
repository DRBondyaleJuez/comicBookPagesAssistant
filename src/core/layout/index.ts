import { liveArea, type LayoutGraph, type Point, type ProjectSettings } from '../model';
import { computeLayout, type PanelShape } from './graph';

/** Gutter-inset panel outlines for a page layout, in page mm. */
export function computePanels(layout: LayoutGraph, settings: ProjectSettings): PanelShape[] {
  return computeLayout(layout, liveArea(settings)).panels;
}

export function polygonPath(points: readonly Point[]): string {
  if (points.length === 0) return '';
  return `M${points.map((p) => `${round(p.x)} ${round(p.y)}`).join('L')}Z`;
}

const round = (v: number) => Math.round(v * 100) / 100;

export * from './adapt';
export * from './graph';
