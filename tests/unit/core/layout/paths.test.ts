import { describe, expect, it } from 'vitest';
import {
  CommandError,
  DocumentStore,
  addDividerPath,
  deleteLayoutNode,
  detachLayoutNode,
  moveLayoutNodes,
  removeDividers,
  setNodeLock,
} from '@core/commands';
import { attachmentAt, extractFaces, solveNodes, validateLayout } from '@core/layout';
import { createProject, liveArea, orderedPageIds, type NodeId } from '@core/model';

function setup() {
  const project = createProject({ name: 'Lines' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  const live = liveArea(project.settings);
  const layout = () => store.project.pages[pageId]!.layout;
  const at = (fx: number, fy: number) => ({ x: live.x + live.width * fx, y: live.y + live.height * fy });
  const draw = (...points: { x: number; y: number }[]) =>
    store.run(addDividerPath, { pageId, points, snap: 1 });
  const pos = (id: NodeId) => solveNodes(layout(), live).get(id)!;
  const faces = () => extractFaces(layout(), live).faces.length;
  return { store, pageId, live, layout, at, draw, pos, faces };
}

describe('drawing divider paths', () => {
  it('draws a straight divider from border to border', () => {
    const { draw, at, layout, faces } = setup();
    const { nodeIds, edgeIds } = draw(at(0.5, 0), at(0.5, 1));
    expect(edgeIds).toHaveLength(1);
    expect(nodeIds.map((id) => layout().nodes.find((n) => n.id === id)!.constraint.type)).toEqual([
      'border',
      'border',
    ]);
    expect(faces()).toBe(2);
    expect(layout().panels).toHaveLength(2);
  });

  it('draws a bent polyline with a free corner', () => {
    const { draw, at, layout, faces } = setup();
    const { nodeIds } = draw(at(0.4, 0), at(0.4, 0.6), at(1, 0.6));
    expect(layout().nodes.find((n) => n.id === nodeIds[1])!.constraint.type).toBe('free');
    expect(faces()).toBe(2);
  });

  it('ends on an existing divider as a T-junction', () => {
    const { draw, at, layout, faces } = setup();
    const { edgeIds } = draw(at(0.5, 0), at(0.5, 1));
    const { nodeIds } = draw(at(0.5, 0.3), at(1, 0.3));
    const t = layout().nodes.find((n) => n.id === nodeIds[0])!;
    expect(t.constraint).toMatchObject({ type: 'edge', edgeId: edgeIds[0] });
    expect(faces()).toBe(3);
  });

  it('adds a node where a new line crosses a divider', () => {
    const { draw, at, layout, faces, live } = setup();
    draw(at(0.5, 0), at(0.5, 1));
    const { nodeIds, edgeIds } = draw(at(0, 0.5), at(1, 0.5));
    expect(nodeIds).toHaveLength(3);
    expect(edgeIds).toHaveLength(2);
    expect(faces()).toBe(4);
    expect(validateLayout(layout(), live)).toEqual([]);
  });

  it('reuses nodes it lands on', () => {
    const { draw, at, layout } = setup();
    const first = draw(at(0.5, 0), at(0.5, 1));
    const count = layout().nodes.length;
    const second = draw(at(0, 0), at(0.5, 1));
    expect(second.nodeIds[1]).toBe(first.nodeIds[1]);
    // The corner became one new border node; nothing else was added.
    expect(layout().nodes.length).toBe(count + 1);
  });

  it('rejects a path that ends in the middle of a panel', () => {
    const { draw, at, layout } = setup();
    const before = layout();
    expect(() => draw(at(0.5, 0), at(0.5, 0.5))).toThrow(CommandError);
    expect(layout()).toBe(before);
  });

  it('snaps points near nodes, the border and dividers', () => {
    const { draw, at, layout, live } = setup();
    const { nodeIds } = draw(at(0.5, 0), at(0.5, 1));
    expect(attachmentAt(layout(), live, { x: at(0.5, 0).x + 0.5, y: live.y + 0.4 }, 1)).toMatchObject({
      kind: 'node',
      nodeId: nodeIds[0],
    });
    expect(attachmentAt(layout(), live, { x: live.x + 0.6, y: at(0, 0.7).y }, 1).kind).toBe('border');
    expect(attachmentAt(layout(), live, { x: at(0.5, 0).x + 0.7, y: at(0, 0.3).y }, 1).kind).toBe('edge');
    expect(attachmentAt(layout(), live, at(0.2, 0.3), 1).kind).toBe('free');
  });
});

describe('node editing', () => {
  /** A chain: V (top to bottom), H1 from a T on V to the right, D from a T on H1 to the bottom, H2 from a T on D to the right. */
  function chain() {
    const s = setup();
    const v = s.draw(s.at(0.4, 0), s.at(0.4, 1));
    const h1 = s.draw(s.at(0.4, 0.3), s.at(1, 0.3));
    const d = s.draw(s.at(0.7, 0.3), s.at(0.7, 1));
    const h2 = s.draw(s.at(0.7, 0.6), s.at(1, 0.6));
    return { ...s, v, t1: h1.nodeIds[0]!, t2: d.nodeIds[0]!, t3: h2.nodeIds[0]! };
  }

  it('drags propagate through chained T-junctions', () => {
    const { store, pageId, v, t1, t2, t3, pos, at, layout, live } = chain();
    expect(layout().panels).toHaveLength(5);
    const before = [t1, t2, t3].map(pos);
    // Move the vertical divider's bottom end right: T1 slides along with it.
    store.run(moveLayoutNodes, {
      pageId,
      moves: [{ nodeId: v.nodeIds[1]!, x: at(0.5, 1).x, y: at(0.5, 1).y }],
    });
    expect(pos(t1).x).toBeGreaterThan(before[0]!.x);
    // H1 starts at T1, so T2 (on H1) moves too, and T3 (on D, which starts at T2) follows.
    expect(pos(t2)).not.toEqual(before[1]);
    expect(pos(t3)).not.toEqual(before[2]);
    // Every T-junction still sits exactly on its host.
    for (const n of layout().nodes) {
      if (n.constraint.type !== 'edge') continue;
      const host = layout().edges.find((e) => e.id === (n.constraint as { edgeId: string }).edgeId)!;
      const a = pos(host.a);
      const b = pos(host.b);
      const p = pos(n.id);
      expect(Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))).toBeLessThan(1e-6);
    }
    expect(validateLayout(layout(), live)).toEqual([]);
    expect(layout().panels).toHaveLength(5);
  });

  it('locked nodes do not move', () => {
    const { store, pageId, v, pos } = chain();
    const id = v.nodeIds[0]!;
    store.run(setNodeLock, { pageId, nodeIds: [id], locked: true });
    const before = pos(id);
    store.run(moveLayoutNodes, { pageId, moves: [{ nodeId: id, x: before.x + 20, y: before.y }] });
    expect(pos(id)).toEqual(before);
  });

  it('detaching a T-junction splits its host so the node bends it', () => {
    const { store, pageId, t1, pos, layout, live } = chain();
    const edges = layout().edges.length;
    store.run(detachLayoutNode, { pageId, nodeId: t1 });
    expect(layout().nodes.find((n) => n.id === t1)!.constraint.type).toBe('free');
    expect(layout().edges.length).toBe(edges + 1);
    expect(validateLayout(layout(), live)).toEqual([]);
    const p = pos(t1);
    store.run(moveLayoutNodes, { pageId, moves: [{ nodeId: t1, x: p.x - 10, y: p.y }] });
    expect(pos(t1).x).toBeCloseTo(p.x - 10);
    expect(validateLayout(layout(), live)).toEqual([]);
    expect(() => store.run(detachLayoutNode, { pageId, nodeId: t1 })).toThrow(/divider/);
  });

  it('refuses to straighten a line into one that rests on itself', () => {
    const s = setup();
    const line = s.draw(s.at(0, 0.3), s.at(0.5, 0.3), s.at(1, 0.3));
    const corner = line.nodeIds[1]!;
    // A divider hangs from the left half, and the corner's other leg ends on that divider.
    s.draw(s.at(0.25, 0.3), s.at(0.25, 1));
    s.draw(s.at(0.5, 0.3), s.at(0.25, 0.6));
    s.store.run(removeDividers, { pageId: s.pageId, edgeIds: [line.edgeIds[1]!] });
    const before = s.layout();
    expect(() => s.store.run(deleteLayoutNode, { pageId: s.pageId, nodeId: corner })).toThrow(/in a loop/);
    expect(s.layout()).toBe(before);
  });

  it('deleting a corner straightens the line; deleting a T-junction merges panels', () => {
    const s = setup();
    const { nodeIds } = s.draw(s.at(0.4, 0), s.at(0.5, 0.5), s.at(0.4, 1));
    expect(s.layout().edges).toHaveLength(2);
    s.store.run(deleteLayoutNode, { pageId: s.pageId, nodeId: nodeIds[1]! });
    expect(s.layout().edges).toHaveLength(1);
    expect(s.layout().panels).toHaveLength(2);

    const c = chain();
    expect(c.layout().panels).toHaveLength(5);
    c.store.run(deleteLayoutNode, { pageId: c.pageId, nodeId: c.t3 });
    expect(c.layout().panels).toHaveLength(4);
    expect(validateLayout(c.layout(), c.live)).toEqual([]);
  });
});
