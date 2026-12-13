/**
 * Layout templates: page layouts stored in live-area-normalized coordinates
 * (0..1), so one template fits any page size. Built-ins are drawn here with
 * the same line tool users have, so they are valid layouts by construction.
 */
import {
  createPanel,
  newId,
  type EdgeId,
  type LayoutGraph,
  type LayoutTemplate,
  type NodeId,
  type Panel,
  type PanelId,
  type Point,
  type Rect,
  type TemplateId,
} from '../model';
import { boundingBox } from '../geometry/vec';
import { addPath, applyConstraints, computeLayout, relayout, snapshotPanels } from './graph';

/** A plain deep copy that also works on Immer drafts (which structuredClone refuses). */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Template space: the live area mapped to the unit square. */
export const UNIT_RECT: Rect = { x: 0, y: 0, width: 1, height: 1 };

const toUnit = (p: Point, live: Rect): Point => ({
  x: live.width > 0 ? (p.x - live.x) / live.width : 0,
  y: live.height > 0 ? (p.y - live.y) / live.height : 0,
});
const fromUnit = (p: Point, live: Rect): Point => ({
  x: live.x + p.x * live.width,
  y: live.y + p.y * live.height,
});

/** Panel looks a template keeps (its content, like images and notes, stays on the page). */
function panelStyle(panel: Panel): Panel {
  return {
    ...panel,
    fill: panel.fill.type === 'image' ? { type: 'none' } : { ...panel.fill },
    border: { ...panel.border, dash: [...panel.border.dash] },
    borderEffect: { ...panel.borderEffect },
    extent: { ...panel.extent },
    notes: '',
  };
}

/** A page layout in template space. Gutters stay in mm. */
export function normalizeLayout(source: LayoutGraph, live: Rect): LayoutGraph {
  const layout = copy(source);
  applyConstraints(layout, live);
  return {
    gutter: layout.gutter,
    nodes: layout.nodes.map((n) => ({ ...n, ...toUnit(n, live), constraint: { ...n.constraint } })),
    edges: layout.edges.map((e) => ({ ...e })),
    panels: layout.panels.map((p) => ({ ...panelStyle(p), seed: toUnit(p.seed, live) })),
  };
}

/**
 * A template laid out on a page: fresh ids, positions scaled to the live area,
 * the page's gutter (per-divider gutters keep their proportion to it), and
 * panels matched to the faces they sit in.
 */
export function instantiateLayout(template: LayoutGraph, live: Rect, gutter: number): LayoutGraph {
  const nodeIds = new Map<NodeId, NodeId>(template.nodes.map((n) => [n.id, newId('node')]));
  const edgeIds = new Map<EdgeId, EdgeId>(template.edges.map((e) => [e.id, newId('edge')]));
  const scale = template.gutter > 0 ? gutter / template.gutter : 1;
  const layout: LayoutGraph = {
    gutter,
    nodes: template.nodes.map((n) => ({
      ...n,
      id: nodeIds.get(n.id)!,
      ...fromUnit(n, live),
      constraint:
        n.constraint.type === 'edge'
          ? { ...n.constraint, edgeId: edgeIds.get(n.constraint.edgeId) ?? n.constraint.edgeId }
          : { ...n.constraint },
    })),
    edges: template.edges.map((e) => ({
      ...e,
      id: edgeIds.get(e.id)!,
      a: nodeIds.get(e.a)!,
      b: nodeIds.get(e.b)!,
      ...(e.gutter !== undefined && { gutter: e.gutter * scale }),
    })),
    panels: template.panels.map((p) => ({
      ...panelStyle(p),
      id: newId('panel'),
      seed: fromUnit(p.seed, live),
    })),
  };
  applyConstraints(layout, live);
  relayout(layout, live, snapshotPanels(layout, live));
  return layout;
}

/**
 * Panels in reading order: rows from top to bottom (a panel joins a row when
 * its top lies above the middle of the row's first panel), then across each
 * row in the reading direction.
 */
export function panelReadingOrder(
  layout: LayoutGraph,
  live: Rect,
  direction: 'ltr' | 'rtl' = 'ltr',
): PanelId[] {
  const boxes = computeLayout(layout, live)
    .panels.map((s) => ({ id: s.id, box: boundingBox(s.face) }))
    .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const rows: (typeof boxes)[] = [];
  for (const b of boxes) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && b.box.y < first.box.y + first.box.height / 2) row.push(b);
    else rows.push([b]);
  }
  const sign = direction === 'rtl' ? -1 : 1;
  return rows.flatMap((row) =>
    row.sort((a, b) => sign * (a.box.x + a.box.width / 2 - (b.box.x + b.box.width / 2))).map((b) => b.id),
  );
}

/** Whether replacing a layout would throw away work: dividers, images, colors or notes. */
export function layoutHasContent(layout: LayoutGraph): boolean {
  return (
    layout.edges.length > 0 || layout.panels.some((p) => p.fill.type !== 'none' || p.notes.trim() !== '')
  );
}

export interface AppliedTemplate {
  layout: LayoutGraph;
  /** Old panel id → the new panel that took over its content (by reading order). */
  moved: Map<PanelId, PanelId>;
}

/**
 * The page layout after applying a template. Panel images and notes move to
 * the new panels in reading order; panels beyond the new count lose them.
 */
export function applyTemplate(
  old: LayoutGraph,
  template: LayoutGraph,
  live: Rect,
  direction: 'ltr' | 'rtl' = 'ltr',
): AppliedTemplate {
  const layout = instantiateLayout(template, live, old.gutter);
  const before = panelReadingOrder(old, live, direction);
  const after = panelReadingOrder(layout, live, direction);
  const moved = new Map<PanelId, PanelId>();
  before.forEach((oldId, i) => {
    const newId = after[i];
    const from = old.panels.find((p) => p.id === oldId);
    const to = layout.panels.find((p) => p.id === newId);
    if (!from || !to || !newId) return;
    moved.set(oldId, newId);
    if (from.fill.type === 'image') to.fill = copy(from.fill);
    to.notes = from.notes;
  });
  return { layout, moved };
}

// ─── Built-in templates ────────────────────────────────────────────────────

/** Built-ins are drawn on a large square, then normalized. */
const REF: Rect = { x: 0, y: 0, width: 1000, height: 1000 };

type P = readonly [number, number];

export interface DrawnLine {
  points: readonly P[];
  /** Its own gutter, in the units of the layout's. */
  gutter?: number | undefined;
  /** Its own `snap`. */
  snap?: number | undefined;
}

/**
 * A layout in template space from lines given in shares of the live area, each
 * ending on the border or on an earlier line (within `snap`).
 */
export function drawLayout(lines: readonly DrawnLine[], snap = 0.001, gutter = 0): LayoutGraph {
  const layout: LayoutGraph = {
    gutter,
    nodes: [],
    edges: [],
    panels: [createPanel({ x: 500, y: 500 })],
  };
  for (const line of lines) {
    const before = snapshotPanels(layout, REF);
    const { edgeIds } = addPath(
      layout,
      REF,
      line.points.map(([x, y]) => ({ x: x * REF.width, y: y * REF.height })),
      (line.snap ?? snap) * REF.width,
    );
    if (line.gutter !== undefined) {
      for (const e of layout.edges) if (edgeIds.includes(e.id)) e.gutter = line.gutter;
    }
    relayout(layout, REF, before);
  }
  return normalizeLayout(layout, REF);
}

const draw = (...lines: P[][]) => drawLayout(lines.map((points) => ({ points })));

const h = (y: number, x0 = 0, x1 = 1): P[] => [
  [x0, y],
  [x1, y],
];
const v = (x: number, y0 = 0, y1 = 1): P[] => [
  [x, y0],
  [x, y1],
];
/** A border-to-border line from (0, y0) to (1, y1). */
const slant = (y0: number, y1: number): P[] => [
  [0, y0],
  [1, y1],
];
/** y on the line through (0, y0) and (1, y1) at x. */
const along = (y0: number, y1: number, x: number) => y0 + (y1 - y0) * x;

type BuiltinSpec = [slug: string, name: string, category: LayoutTemplate['category'], lines: () => P[][]];

const BUILTINS: BuiltinSpec[] = [
  ['splash', 'Full splash', 'splash', () => []],
  ['splash-strip', 'Splash + bottom strip', 'splash', () => [h(0.78), v(0.5, 0.78, 1)]],
  [
    'splash-inset',
    'Splash with corner inset',
    'splash',
    () => [
      [
        [0, 0.3],
        [0.36, 0.3],
        [0.36, 0],
      ],
    ],
  ],
  ['big-top-3', 'Big top + 3 bottom', 'splash', () => [h(0.6), v(1 / 3, 0.6), v(2 / 3, 0.6)]],
  ['rows-2', '2 rows', 'grid', () => [h(0.5)]],
  ['rows-3', '3 rows', 'grid', () => [h(1 / 3), h(2 / 3)]],
  ['columns-2', '2 columns', 'grid', () => [v(0.5)]],
  ['grid-2x2', '2 × 2', 'grid', () => [h(0.5), v(0.5)]],
  ['grid-2x3', '2 × 3', 'grid', () => [h(1 / 3), h(2 / 3), v(0.5)]],
  ['grid-3x3', '3 × 3 nine-panel', 'grid', () => [h(1 / 3), h(2 / 3), v(1 / 3), v(2 / 3)]],
  ['widescreen', 'Widescreen strips', 'grid', () => [h(0.25), h(0.5), h(0.75)]],
  [
    'staggered',
    'Staggered',
    'grid',
    () => [h(1 / 3), h(2 / 3), v(0.38, 0, 1 / 3), v(0.62, 1 / 3, 2 / 3), v(0.45, 2 / 3, 1)],
  ],
  ['conversation', 'Conversation grid', 'grid', () => [h(0.25), h(0.5), h(0.75), v(0.5)]],
  [
    'l-shape',
    'L-shape',
    'grid',
    () => [
      [
        [0.55, 0],
        [0.55, 0.5],
        [1, 0.5],
      ],
      h(0.8),
      v(0.5, 0.8, 1),
    ],
  ],
  [
    'action-diagonals',
    'Action diagonals',
    'action',
    () => [
      slant(0.3, 0.42),
      slant(0.72, 0.58),
      [
        [0.55, along(0.3, 0.42, 0.55)],
        [0.45, along(0.72, 0.58, 0.45)],
      ],
    ],
  ],
  [
    'shattered',
    'Shattered',
    'action',
    () => [
      slant(0.45, 0.25),
      [
        [0.4, 0],
        [0.62, along(0.45, 0.25, 0.62)],
      ],
      slant(0.8, 0.6),
      [
        [0.5, along(0.45, 0.25, 0.5)],
        [0.42, along(0.8, 0.6, 0.42)],
      ],
    ],
  ],
  [
    'impact',
    'Impact wedge',
    'action',
    () => [
      [
        [0, 0.15],
        [1, 0.55],
      ],
      [
        [0, 0.85],
        [1, 0.55],
      ],
    ],
  ],
  [
    'manga-diagonals',
    'Manga action diagonals',
    'manga',
    () => [
      slant(0.25, 0.35),
      slant(0.65, 0.5),
      [
        [0.6, along(0.25, 0.35, 0.6)],
        [0.35, along(0.65, 0.5, 0.35)],
      ],
      [
        [0.7, along(0.65, 0.5, 0.7)],
        [0.7, 1],
      ],
    ],
  ],
  ['manga-stack', 'Manga tall column', 'manga', () => [v(0.62), h(1 / 3, 0, 0.62), h(2 / 3, 0, 0.62)]],
  ['webtoon', 'Vertical webtoon beats', 'manga', () => [h(0.2), h(0.45), h(0.62), h(0.85)]],
];

let builtins: LayoutTemplate[] | null = null;

/** The built-in templates (built once, on first use). */
export function builtinTemplates(): LayoutTemplate[] {
  builtins ??= BUILTINS.map(([slug, name, category, lines]) => ({
    id: `tpl_builtin-${slug}` as TemplateId,
    name,
    category,
    layout: draw(...lines()),
  }));
  return builtins;
}

/** A template by id, by its short id ("grid-2x3") or by name, among the built-ins and `own`. */
export function findTemplate(own: readonly LayoutTemplate[], ref: string): LayoutTemplate | undefined {
  const all = [...builtinTemplates(), ...own];
  const wanted = ref.trim().toLowerCase();
  return (
    all.find((t) => t.id === ref) ??
    all.find((t) => t.id.toLowerCase() === `tpl_builtin-${wanted}`) ??
    all.find((t) => t.name.toLowerCase() === wanted)
  );
}

export const isBuiltinTemplate = (id: TemplateId) => id.startsWith('tpl_builtin-');
