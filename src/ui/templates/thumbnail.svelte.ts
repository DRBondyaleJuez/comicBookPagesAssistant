import { computeLayout, instantiateLayout, polygonPath } from '@core/layout';
import { liveArea, type LayoutGraph, type LayoutTemplate, type ProjectSettings } from '@core/model';

const cache = new WeakMap<LayoutGraph, { key: string; paths: string[] }>();

/** A template's panels as SVG paths at the page's proportions, in mm from the live area's corner. */
export function templateThumbnail(template: LayoutTemplate, settings: ProjectSettings): string[] {
  const { width, height } = liveArea(settings);
  const key = `${width}x${height}:${settings.defaultGutter}`;
  const hit = cache.get(template.layout);
  if (hit?.key === key) return hit.paths;
  const rect = { x: 0, y: 0, width, height };
  const layout = $state.snapshot(template.layout) as LayoutGraph;
  const placed = instantiateLayout(layout, rect, settings.defaultGutter);
  const paths = computeLayout(placed, rect).panels.map((p) => polygonPath(p.polygon));
  cache.set(template.layout, { key, paths });
  return paths;
}
