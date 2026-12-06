import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  LayoutError,
  applyConstraints,
  computeLayout,
  extractFaces,
  gutterRegion,
  matchPanels,
  overlapArea,
  regionAreaWithin,
  relayout,
  snapshotPanels,
  solveNodes,
  splitFace,
  validateLayout,
} from '@core/layout';
import { polygonArea, polygonContains, rectPolygon } from '@core/geometry';
import {
  createPanel,
  newId,
  type BorderSide,
  type EdgeId,
  type LayoutGraph,
  type LayoutNode,
  type NodeId,
  type Rect,
} from '@core/model';

const live: Rect = { x: 10, y: 10, width: 100, height: 200 };
const LIVE_AREA = live.width * live.height;
const p = (x: number, y: number) => ({ x, y });

function emptyLayout(gutter = 4): LayoutGraph {
  return { gutter, nodes: [], edges: [], panels: [createPanel(p(60, 110))] };
}

function border(side: BorderSide, t: number): LayoutNode {
  return { id: newId('node'), x: 0, y: 0, constraint: { type: 'border', side, t }, locked: false };
}
function onEdge(edgeId: EdgeId, t: number): LayoutNode {
  return { id: newId('node'), x: 0, y: 0, constraint: { type: 'edge', edgeId, t }, locked: false };
}
function free(x: number, y: number): LayoutNode {
  return { id: newId('node'), x, y, constraint: { type: 'free' }, locked: false };
}

/** Adds nodes and an edge between the first two; returns the edge id. */
function connect(layout: LayoutGraph, a: LayoutNode, b: LayoutNode, gutter?: number): EdgeId {
  for (const n of [a, b]) if (!layout.nodes.includes(n)) layout.nodes.push(n);
  const id = newId('edge');
  layout.edges.push({ id, a: a.id, b: b.id, ...(gutter !== undefined && { gutter }) });
  return id;
}

function finish(layout: LayoutGraph) {
  relayout(layout, live, []);
  return layout;
}

const areas = (layout: LayoutGraph) =>
  computeLayout(layout, live)
    .panels.map((s) => polygonArea(s.polygon))
    .sort((a, b) => a - b);

describe('constraint solver', () => {
  it('places border nodes on their side', () => {
    const layout = emptyLayout();
    const top = border('top', 0.25);
    const right = border('right', 0.5);
    layout.nodes.push(top, right);
    const pos = solveNodes(layout, live);
    expect(pos.get(top.id)).toEqual(p(35, 10));
    expect(pos.get(right.id)).toEqual(p(110, 110));
  });

  it('resolves chains of T-junctions in dependency order', () => {
    const layout = emptyLayout();
    const vertical = connect(layout, border('top', 0.5), border('bottom', 0.5));
    const t1 = onEdge(vertical, 0.5);
    const horizontal = connect(layout, t1, border('right', 0.5));
    const t2 = onEdge(horizontal, 0.5);
    connect(layout, t2, border('bottom', 0.75));
    // Put the dependent nodes first so input order does not matter.
    layout.nodes.reverse();
    const pos = solveNodes(layout, live);
    expect(pos.get(t1.id)).toEqual(p(60, 110));
    expect(pos.get(t2.id)).toEqual(p(85, 110));

    // Moving the vertical divider drags both junctions along.
    const top = layout.nodes.find((n) => n.constraint.type === 'border' && n.constraint.side === 'top')!;
    if (top.constraint.type === 'border') top.constraint.t = 0.3;
    const bottom = layout.edges.find((e) => e.id === vertical)!.b;
    const b = layout.nodes.find((n) => n.id === bottom)!;
    if (b.constraint.type === 'border') b.constraint.t = 0.3;
    const moved = solveNodes(layout, live);
    expect(moved.get(t1.id)).toEqual(p(40, 110));
    expect(moved.get(t2.id)).toEqual(p(75, 110));
  });

  it('rejects dependency cycles', () => {
    const layout = emptyLayout();
    const a = free(30, 30);
    const b = free(80, 80);
    const c = free(30, 80);
    const ab = connect(layout, a, b);
    const bc = connect(layout, b, c);
    a.constraint = { type: 'edge', edgeId: bc, t: 0.5 };
    b.constraint = { type: 'edge', edgeId: ab, t: 0.5 };
    expect(() => solveNodes(layout, live)).toThrow(LayoutError);
    expect(validateLayout(layout, live).map((i) => i.code)).toContain('cycle');
  });
});

describe('face extraction', () => {
  it('returns the live area for an empty layout', () => {
    const { faces } = extractFaces(emptyLayout(), live);
    expect(faces).toHaveLength(1);
    expect(faces[0]!.area).toBe(LIVE_AREA);
  });

  it('handles a T-junction', () => {
    const layout = emptyLayout();
    const v = connect(layout, border('top', 0.5), border('bottom', 0.5));
    connect(layout, onEdge(v, 0.4), border('right', 0.4));
    finish(layout);
    const { faces } = extractFaces(layout, live);
    expect(faces.map((f) => f.area).sort((a, b) => a - b)).toEqual([4000, 6000, 10000]);
    expect(layout.panels).toHaveLength(3);
  });

  it('handles diagonals and a four-way crossing at a free node', () => {
    const layout = emptyLayout();
    const c = free(60, 110);
    connect(layout, border('top', 0), c);
    connect(layout, c, border('bottom', 1));
    connect(layout, border('top', 1), c);
    connect(layout, c, border('bottom', 0));
    finish(layout);
    const { faces } = extractFaces(layout, live);
    expect(faces).toHaveLength(4);
    expect(faces.reduce((s, f) => s + f.area, 0)).toBeCloseTo(LIVE_AREA);
    expect(validateLayout(layout, live)).toEqual([]);
  });

  it('prunes and reports dangling and detached edges', () => {
    const layout = emptyLayout();
    const dangling = connect(layout, border('top', 0.5), free(60, 50));
    const a = free(30, 150);
    const b = free(50, 150);
    const c = free(40, 170);
    const loop = connect(layout, a, b);
    connect(layout, b, c);
    connect(layout, c, a);
    const result = extractFaces(layout, live);
    expect(result.faces).toHaveLength(1);
    expect(result.dangling).toEqual([dangling]);
    expect(result.detached).toContain(loop);
    const codes = validateLayout(layout, live).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['dangling', 'detached']));
  });
});

describe('gutter insets', () => {
  it('insets interior sides by half the gutter and border sides by nothing', () => {
    const layout = emptyLayout(4);
    connect(layout, border('top', 0.5), border('bottom', 0.5));
    finish(layout);
    const { panels } = computeLayout(layout, live);
    expect(panels).toHaveLength(2);
    for (const panel of panels) expect(polygonArea(panel.polygon)).toBeCloseTo(48 * 200, 2);
    const xs = panels.flatMap((s) => s.polygon.map((q) => q.x));
    expect(Math.min(...xs)).toBeCloseTo(10);
    expect(Math.max(...xs)).toBeCloseTo(110);
  });

  it('uses per-edge gutter overrides', () => {
    const layout = emptyLayout(4);
    connect(layout, border('left', 0.5), border('right', 0.5), 10);
    finish(layout);
    expect(areas(layout)).toEqual([expect.closeTo(95 * 100, 2), expect.closeTo(95 * 100, 2)]);
  });

  it('mitres reflex corners of bent dividers', () => {
    // An L-shaped divider: from the top border down to a bend, then right to the border.
    const layout = emptyLayout(4);
    const bend = free(60, 110);
    connect(layout, border('top', 0.5), bend);
    connect(layout, bend, border('right', 0.5));
    finish(layout);
    // Top-right panel: 48 × 98. The L-shaped panel loses both half-strips and the 2 × 2 mitre.
    expect(areas(layout)).toEqual([
      expect.closeTo(48 * 98, 1),
      expect.closeTo(LIVE_AREA - 50 * 100 - 2 * 100 - 2 * 50 - 2 * 2, 1),
    ]);
  });

  it('keeps gutters equal on every side of a T-junction', () => {
    const layout = emptyLayout(6);
    const v = connect(layout, border('top', 0.5), border('bottom', 0.5));
    connect(layout, onEdge(v, 0.5), border('right', 0.5));
    finish(layout);
    expect(areas(layout)).toEqual([
      expect.closeTo(47 * 97, 1),
      expect.closeTo(47 * 97, 1),
      expect.closeTo(47 * 200, 1),
    ]);
  });

  it('drops faces narrower than the gutter', () => {
    const layout = emptyLayout(4);
    connect(layout, border('top', 0.01), border('bottom', 0.01));
    finish(layout);
    expect(computeLayout(layout, live).panels).toHaveLength(1);
    expect(validateLayout(layout, live, { minPanelSize: 2 }).map((i) => i.code)).toEqual(['small-panel']);
  });
});

describe('panel identity', () => {
  it('keeps ids, styles and attachments across a split', () => {
    const layout = emptyLayout();
    const original = layout.panels[0]!;
    original.border.width = 2;
    original.notes = 'keep me';
    const result = splitFace(layout, live, p(60, 60), p(1, 0))!;
    expect(result.match.split).toEqual([{ from: original.id, into: [result.match.created[0]] }]);
    expect(layout.panels).toHaveLength(2);
    const kept = layout.panels.find((x) => x.id === original.id)!;
    expect(kept.notes).toBe('keep me');
    const added = layout.panels.find((x) => x.id !== original.id)!;
    expect(added.border.width).toBe(2);
    expect(added.notes).toBe('');
    const shapes = computeLayout(layout, live).panels;
    for (const panel of layout.panels) {
      expect(polygonContains(shapes.find((s) => s.id === panel.id)!.face, panel.seed)).toBe(true);
    }
  });

  it('reports merges when a divider is removed', () => {
    const layout = emptyLayout();
    const { edgeId } = splitFace(layout, live, p(60, 60), p(1, 0))!;
    const [a, b] = layout.panels.map((x) => x.id);
    const before = snapshotPanels(layout, live);
    layout.edges = layout.edges.filter((e) => e.id !== edgeId);
    layout.nodes = [];
    const match = relayout(layout, live, before);
    expect(layout.panels).toHaveLength(1);
    expect(match.merged).toHaveLength(1);
    expect([a, b]).toContain(match.merged[0]!.into);
  });

  it('falls back to overlap when no seed lands in a face', () => {
    const id = newId('panel');
    const faces = [
      rectPolygon({ x: 0, y: 0, width: 10, height: 10 }),
      rectPolygon({ x: 10, y: 0, width: 10, height: 10 }),
    ];
    const match = matchPanels(
      [{ id, seed: p(50, 50), polygon: rectPolygon({ x: 8, y: 0, width: 12, height: 10 }) }],
      faces,
    );
    expect(match.ids[1]).toBe(id);
    expect(match.created).toHaveLength(1);
    expect(match.split).toEqual([{ from: id, into: [match.ids[0]] }]);
  });
});

describe('splitFace', () => {
  it('builds rows and columns with T-junctions', () => {
    const layout = emptyLayout(4);
    splitFace(layout, live, p(60, 10 + 200 / 3), p(1, 0));
    splitFace(layout, live, p(60, 10 + 400 / 3), p(1, 0));
    const middle = splitFace(layout, live, p(60, 110), p(0, 1))!;
    expect(layout.panels).toHaveLength(4);
    const kinds = middle.nodeIds.map((id) => layout.nodes.find((n) => n.id === id)!.constraint.type);
    expect(kinds).toEqual(['edge', 'edge']);
    expect(validateLayout(layout, live)).toEqual([]);
  });

  it('reuses nodes and corners near the cut ends', () => {
    const layout = emptyLayout();
    splitFace(layout, live, p(60, 110), p(0, 1));
    const count = layout.nodes.length;
    // A diagonal from the top-left corner to the bottom of the divider.
    const r = splitFace(layout, live, p(35, 110), p(50, 200))!;
    expect(r).not.toBeNull();
    expect(layout.nodes.length).toBe(count + 1);
    expect(validateLayout(layout, live)).toEqual([]);
  });
});

describe('validation', () => {
  it('reports dividers that cross without a node', () => {
    const layout = emptyLayout();
    connect(layout, border('top', 0.5), border('bottom', 0.5));
    connect(layout, border('left', 0.5), border('right', 0.5));
    applyConstraints(layout, live);
    expect(validateLayout(layout, live).map((i) => i.code)).toEqual(['crossing']);
  });

  it('reports nodes outside the live area and coincident nodes', () => {
    const layout = emptyLayout();
    connect(layout, border('top', 0.5), free(200, 50));
    expect(validateLayout(layout, live).map((i) => i.code)).toContain('outside');
    const other = emptyLayout();
    connect(other, border('top', 0.5), border('top', 0.5));
    expect(validateLayout(other, live).map((i) => i.code)).toEqual(
      expect.arrayContaining(['zero-length', 'coincident']),
    );
  });
});

describe('properties', () => {
  const cut = fc.record({
    x: fc.double({ min: 0.03, max: 0.97, noNaN: true }),
    y: fc.double({ min: 0.03, max: 0.97, noNaN: true }),
    angle: fc.double({ min: 0, max: Math.PI, noNaN: true }),
  });

  it('random splits tile the live area, minus gutters', () => {
    fc.assert(
      fc.property(fc.array(cut, { minLength: 1, maxLength: 7 }), fc.constantFrom(0, 3, 5), (cuts, gutter) => {
        const layout = emptyLayout(gutter);
        for (const c of cuts) {
          splitFace(
            layout,
            live,
            p(live.x + live.width * c.x, live.y + live.height * c.y),
            p(Math.cos(c.angle), Math.sin(c.angle)),
          );
        }
        expect(validateLayout(layout, live)).toEqual([]);

        const { faces, graph } = extractFaces(layout, live);
        expect(faces.reduce((s, f) => s + f.area, 0)).toBeCloseTo(LIVE_AREA, 3);
        expect(layout.panels).toHaveLength(faces.length);
        expect(new Set(layout.panels.map((x) => x.id)).size).toBe(faces.length);

        const { panels } = computeLayout(layout, live);
        for (const panel of panels) {
          // Every panel sits inside its own face.
          expect(overlapArea(panel.polygon, panel.face)).toBeCloseTo(polygonArea(panel.polygon), 1);
        }
        if (panels.length === faces.length) {
          const gutters = regionAreaWithin(gutterRegion(layout, graph, faces), rectPolygon(live));
          const total = panels.reduce((s, x) => s + polygonArea(x.polygon), 0);
          expect(Math.abs(total + gutters - LIVE_AREA)).toBeLessThan(0.5);
        }
      }),
      { numRuns: 150 },
    );
  });

  it('dragging a split divider keeps the graph valid and the panels attached', () => {
    fc.assert(
      fc.property(
        fc.array(cut, { minLength: 2, maxLength: 5 }),
        fc.double({ min: 0.05, max: 0.95, noNaN: true }),
        (cuts, t) => {
          const layout = emptyLayout(4);
          for (const c of cuts) {
            splitFace(
              layout,
              live,
              p(live.x + live.width * c.x, live.y + live.height * c.y),
              p(Math.cos(c.angle), Math.sin(c.angle)),
            );
          }
          const ids = new Set(layout.panels.map((x) => x.id));
          const node = layout.nodes.find((n) => n.constraint.type === 'border')!;
          const before = snapshotPanels(layout, live);
          if (node.constraint.type === 'border') node.constraint.t = t;
          applyConstraints(layout, live);
          if (validateLayout(layout, live).length) return; // moving a border node can make dividers cross
          relayout(layout, live, before);
          const kept = layout.panels.filter((x) => ids.has(x.id)).length;
          expect(kept).toBeGreaterThanOrEqual(1);
          expect(layout.panels.length).toBe(extractFaces(layout, live).faces.length);
        },
      ),
      { numRuns: 100 },
    );
  });
});

export type { NodeId };
