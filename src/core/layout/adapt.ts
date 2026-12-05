import {
  liveArea,
  type Element,
  type Guides,
  type LayoutGraph,
  type LayoutNode,
  type Page,
  type Point,
  type ProjectSettings,
  type Rect,
} from '../model';

/**
 * How existing pages follow a change of page size or padding.
 * - scale: everything is scaled uniformly and centered; the layout is fitted to the new live area.
 * - keep: elements stay where they are (anchored top-left); layout nodes keep their offset from
 *   the live area's top-left corner and are clamped into it.
 * - refit: the layout is stretched to the new live area; free elements follow per axis and
 *   are resized uniformly so they keep their proportions.
 */
export type AdaptMode = 'scale' | 'keep' | 'refit';
export const ADAPT_MODES: readonly AdaptMode[] = ['scale', 'keep', 'refit'];

const EPS = 1e-6;
const MIN_EDGE = 0.01;

/** True when a settings change moves the trim or the live area. */
export function geometryChanged(a: ProjectSettings, b: ProjectSettings): boolean {
  return (
    a.width !== b.width ||
    a.height !== b.height ||
    a.padding.top !== b.padding.top ||
    a.padding.bottom !== b.padding.bottom ||
    a.padding.left !== b.padding.left ||
    a.padding.right !== b.padding.right
  );
}

type PointMap = (p: Point) => Point;

function rectMap(from: Rect, to: Rect): PointMap {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  return (p) => ({ x: to.x + (p.x - from.x) * sx, y: to.y + (p.y - from.y) * sy });
}

const trim = (s: ProjectSettings): Rect => ({ x: 0, y: 0, width: s.width, height: s.height });

/** Problems that make a layout graph unusable for the given settings. Empty when valid. */
export function layoutIssues(layout: LayoutGraph, settings: ProjectSettings): string[] {
  const live = liveArea(settings);
  const issues: string[] = [];
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  for (const n of layout.nodes) {
    if (
      n.x < live.x - EPS ||
      n.y < live.y - EPS ||
      n.x > live.x + live.width + EPS ||
      n.y > live.y + live.height + EPS
    ) {
      issues.push(`Node ${n.id} is outside the live area`);
    }
    if (n.constraint.type === 'border') {
      const off =
        n.constraint.side === 'top'
          ? Math.abs(n.y - live.y)
          : n.constraint.side === 'bottom'
            ? Math.abs(n.y - live.y - live.height)
            : n.constraint.side === 'left'
              ? Math.abs(n.x - live.x)
              : Math.abs(n.x - live.x - live.width);
      if (off > EPS) issues.push(`Node ${n.id} is off its ${n.constraint.side} border`);
    }
  }
  for (const e of layout.edges) {
    const a = byId.get(e.a);
    const b = byId.get(e.b);
    if (!a || !b) issues.push(`Edge ${e.id} has a missing node`);
    else if (Math.hypot(a.x - b.x, a.y - b.y) < MIN_EDGE) issues.push(`Edge ${e.id} has no length`);
  }
  for (let i = 0; i < layout.nodes.length; i++) {
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const a = layout.nodes[i]!;
      const b = layout.nodes[j]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < MIN_EDGE) issues.push(`Nodes ${a.id} and ${b.id} coincide`);
    }
  }
  return issues;
}

/** Puts border nodes exactly on their side and T-junction nodes on their edge, and updates `t`. */
function settleConstraints(nodes: LayoutNode[], layout: LayoutGraph, live: Rect) {
  for (const n of nodes) {
    if (n.constraint.type !== 'border') continue;
    const horizontal = n.constraint.side === 'top' || n.constraint.side === 'bottom';
    if (n.constraint.side === 'top') n.y = live.y;
    if (n.constraint.side === 'bottom') n.y = live.y + live.height;
    if (n.constraint.side === 'left') n.x = live.x;
    if (n.constraint.side === 'right') n.x = live.x + live.width;
    const t = horizontal
      ? live.width > 0
        ? (n.x - live.x) / live.width
        : 0
      : live.height > 0
        ? (n.y - live.y) / live.height
        : 0;
    n.constraint.t = Math.min(1, Math.max(0, t));
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = new Map(layout.edges.map((e) => [e.id, e]));
  // T-junctions can sit on edges that end in other T-junctions; settle in a few passes.
  for (let pass = 0; pass < nodes.length; pass++) {
    let moved = false;
    for (const n of nodes) {
      if (n.constraint.type !== 'edge') continue;
      const edge = edges.get(n.constraint.edgeId);
      const a = edge && byId.get(edge.a);
      const b = edge && byId.get(edge.b);
      if (!a || !b) continue;
      const x = a.x + (b.x - a.x) * n.constraint.t;
      const y = a.y + (b.y - a.y) * n.constraint.t;
      if (Math.abs(x - n.x) > EPS || Math.abs(y - n.y) > EPS) moved = true;
      n.x = x;
      n.y = y;
    }
    if (!moved) break;
  }
}

function mappedNodes(layout: LayoutGraph, map: PointMap, clampTo?: Rect): LayoutNode[] {
  return layout.nodes.map((n) => {
    let { x, y } = map(n);
    if (clampTo) {
      x = Math.min(clampTo.x + clampTo.width, Math.max(clampTo.x, x));
      y = Math.min(clampTo.y + clampTo.height, Math.max(clampTo.y, y));
    }
    return { ...n, x, y, constraint: { ...n.constraint } };
  });
}

/** Moves a layout graph from one live area to another. Always leaves a valid graph. */
export function adaptLayout(
  layout: LayoutGraph,
  from: ProjectSettings,
  to: ProjectSettings,
  mode: AdaptMode,
) {
  const fromLive = liveArea(from);
  const toLive = liveArea(to);
  const stretch = rectMap(fromLive, toLive);
  let nodes: LayoutNode[];
  let seedMap = stretch;

  if (mode === 'keep') {
    const shift: PointMap = (p) => ({ x: p.x - fromLive.x + toLive.x, y: p.y - fromLive.y + toLive.y });
    nodes = mappedNodes(layout, shift, toLive);
    settleConstraints(nodes, layout, toLive);
    if (layoutIssues({ ...layout, nodes }, to).length > 0) {
      // Clamping collapsed part of the layout: fall back to fitting it.
      nodes = mappedNodes(layout, stretch);
    } else {
      seedMap = (p) => {
        const q = shift(p);
        return {
          x: Math.min(toLive.x + toLive.width, Math.max(toLive.x, q.x)),
          y: Math.min(toLive.y + toLive.height, Math.max(toLive.y, q.y)),
        };
      };
    }
  } else {
    nodes = mappedNodes(layout, stretch);
  }
  settleConstraints(nodes, layout, toLive);

  layout.nodes = nodes;
  for (const panel of layout.panels) panel.seed = seedMap(panel.seed);
  if (layout.gutter === from.defaultGutter) layout.gutter = to.defaultGutter;
}

interface ElementTransform {
  /** Where an element's center goes. */
  center: PointMap;
  /** Uniform size factor. */
  size: number;
}

function elementTransform(
  from: ProjectSettings,
  to: ProjectSettings,
  mode: AdaptMode,
): ElementTransform | null {
  if (mode === 'keep') return null;
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  const s = Math.min(sx, sy);
  if (mode === 'scale') {
    const ox = (to.width - from.width * s) / 2;
    const oy = (to.height - from.height * s) / 2;
    return { center: (p) => ({ x: ox + p.x * s, y: oy + p.y * s }), size: s };
  }
  return { center: rectMap(trim(from), trim(to)), size: s };
}

function transformElement(e: Element, t: ElementTransform) {
  const c = t.center({ x: e.x + e.width / 2, y: e.y + e.height / 2 });
  e.width *= t.size;
  e.height *= t.size;
  e.x = c.x - e.width / 2;
  e.y = c.y - e.height / 2;
  switch (e.type) {
    case 'shape':
      e.stroke.width *= t.size;
      e.cornerRadius *= t.size;
      if (e.fill.type === 'image') {
        e.fill.image.offsetX *= t.size;
        e.fill.image.offsetY *= t.size;
      }
      break;
    case 'image':
      e.image.offsetX *= t.size;
      e.image.offsetY *= t.size;
      break;
    case 'text':
      e.style.fontSize *= t.size;
      e.style.outline.width *= t.size;
      break;
    case 'balloon':
      e.style.fontSize *= t.size;
      e.style.outline.width *= t.size;
      e.stroke.width *= t.size;
      e.padding *= t.size;
      for (const tail of e.tails) {
        tail.tip = t.center(tail.tip);
        tail.baseWidth *= t.size;
      }
      break;
    case 'group':
      for (const child of e.children) transformElement(child, t);
      break;
  }
}

/** Adapts one page (in place, so it works on Immer drafts) to new page settings. */
export function adaptPage(page: Page, from: ProjectSettings, to: ProjectSettings, mode: AdaptMode) {
  adaptLayout(page.layout, from, to, mode);
  const t = elementTransform(from, to, mode);
  if (!t) return;
  for (const e of page.elements) transformElement(e, t);
  adaptGuides(page.guides, from, to, mode);
}

/** Moves guides (in place) the way `mode` moves free elements. */
export function adaptGuides(guides: Guides, from: ProjectSettings, to: ProjectSettings, mode: AdaptMode) {
  const t = elementTransform(from, to, mode);
  if (!t) return;
  guides.vertical = guides.vertical.map((x) => t.center({ x, y: 0 }).x);
  guides.horizontal = guides.horizontal.map((y) => t.center({ x: 0, y }).y);
}
