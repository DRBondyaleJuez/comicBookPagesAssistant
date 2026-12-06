import { describe, expect, it } from 'vitest';
import {
  CommandError,
  DocumentStore,
  mergePanels,
  moveDivider,
  moveLayoutNodes,
  removeDividers,
  setDividerGutter,
  splitPanel,
  splitPanelGrid,
  updatePanels,
} from '@core/commands';
import { computeLayout, validateLayout } from '@core/layout';
import { boundingBox, polygonArea } from '@core/geometry';
import { ProjectSchema, createProject, liveArea, orderedPageIds, type PanelId } from '@core/model';

function setup() {
  const project = createProject({ name: 'Layout' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  const live = liveArea(project.settings);
  const layout = () => store.project.pages[pageId]!.layout;
  const shapes = () => computeLayout(layout(), live).panels;
  const boxOf = (id: PanelId) => boundingBox(shapes().find((s) => s.id === id)!.polygon);
  return { store, pageId, live, layout, shapes, boxOf };
}

describe('layout commands', () => {
  it('splits a panel in one undoable step', () => {
    const { store, pageId, live, layout } = setup();
    const first = layout().panels[0]!.id;
    const result = store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 3 },
      direction: { x: 1, y: 0 },
    });
    expect(layout().panels).toHaveLength(2);
    expect(result.created).toHaveLength(1);
    expect(layout().panels.map((p) => p.id)).toContain(first);
    expect(ProjectSchema.safeParse(store.project).success).toBe(true);
    store.undo();
    expect(layout().panels).toHaveLength(1);
  });

  it('rejects a split outside any panel', () => {
    const { store, pageId } = setup();
    expect(() =>
      store.run(splitPanel, { pageId, through: { x: -50, y: -50 }, direction: { x: 1, y: 0 } }),
    ).toThrow(CommandError);
  });

  it('splits into rows and columns by ratio', () => {
    const { store, pageId, live, layout, shapes } = setup();
    const panel = layout().panels[0]!.id;
    store.run(splitPanelGrid, { pageId, panelId: panel, axis: 'rows', ratios: [1, 2, 1] });
    const heights = shapes()
      .map((s) => boundingBox(s.polygon))
      .sort((a, b) => a.y - b.y)
      .map((b) => b.height);
    const g = layout().gutter;
    const unit = (live.height - 2 * g) / 4;
    // Outer rows lose half a gutter, the middle row a whole one.
    expect(heights[0]).toBeCloseTo(live.height / 4 - g / 2, 3);
    expect(heights[1]).toBeCloseTo(live.height / 2 - g, 3);
    expect(heights[2]).toBeCloseTo(live.height / 4 - g / 2, 3);
    expect(unit).toBeGreaterThan(0);
    expect(store.history.entries.at(-1)?.label).toBe('Split into 3 rows');
  });

  it('dragging a shared divider resizes every panel on it and keeps gutters', () => {
    const { store, pageId, live, layout, boxOf } = setup();
    store.run(splitPanelGrid, { pageId, panelId: layout().panels[0]!.id, axis: 'rows', ratios: [1, 1, 1] });
    const byY = () => [...layout().panels].sort((a, b) => a.seed.y - b.seed.y);
    const [top, middle] = byY();
    store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: middle!.seed.y },
      direction: { x: 0, y: 1 },
    });
    expect(layout().panels).toHaveLength(4);
    const middles = layout().panels.filter(
      (p) => p.id !== top!.id && Math.abs(p.seed.y - middle!.seed.y) < 1,
    );
    expect(middles).toHaveLength(2);

    // The divider under the top row.
    const topBox = boxOf(top!.id);
    const g = layout().gutter;
    const dividerY = topBox.y + topBox.height + g / 2;
    const edge = layout().edges.find((e) => {
      const ys = [e.a, e.b].map((id) => layout().nodes.find((n) => n.id === id)!.y);
      return ys.every((y) => Math.abs(y - dividerY) < 0.01);
    })!;
    const before = middles.map((p) => boxOf(p.id));
    store.run(moveDivider, { pageId, edgeId: edge.id, dx: 0, dy: 12, keepAngle: false });

    expect(boxOf(top!.id).height).toBeCloseTo(topBox.height + 12, 3);
    middles.forEach((p, i) => {
      const after = boxOf(p.id);
      expect(after.y).toBeCloseTo(before[i]!.y + 12, 3);
      expect(after.height).toBeCloseTo(before[i]!.height - 12, 3);
    });
    // Gutter between the top row and the middle row is still g.
    expect(boxOf(middles[0]!.id).y - (boxOf(top!.id).y + boxOf(top!.id).height)).toBeCloseTo(g, 3);
    expect(validateLayout(layout(), live)).toEqual([]);
  });

  it('keeps the angle of a diagonal divider when asked', () => {
    const { store, pageId, live, layout } = setup();
    const { edgeId } = store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 1, y: 0.3 },
    });
    const angle = () => {
      const e = layout().edges.find((x) => x.id === edgeId)!;
      const [a, b] = [e.a, e.b].map((id) => layout().nodes.find((n) => n.id === id)!);
      return Math.atan2(b!.y - a!.y, b!.x - a!.x);
    };
    const start = angle();
    store.run(moveDivider, { pageId, edgeId, dx: 5, dy: 20, keepAngle: true });
    expect(angle()).toBeCloseTo(start, 6);
  });

  it('rejects moves that would leave a sliver', () => {
    const { store, pageId, live, layout } = setup();
    const { edgeId } = store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 0, y: 1 },
    });
    const before = layout();
    expect(() =>
      store.run(moveDivider, { pageId, edgeId, dx: live.width / 2 - 1, dy: 0, keepAngle: false }),
    ).toThrow(/smaller/);
    expect(layout()).toBe(before);
  });

  it('moves single nodes and merges consecutive moves', () => {
    const { store, pageId, live, layout } = setup();
    store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 0, y: 1 },
    });
    const node = layout().nodes[0]!;
    const entries = store.history.entries.length;
    store.run(moveLayoutNodes, { pageId, moves: [{ nodeId: node.id, x: node.x + 3, y: 0 }], merge: 'drag' });
    store.run(moveLayoutNodes, { pageId, moves: [{ nodeId: node.id, x: node.x + 6, y: 0 }], merge: 'drag' });
    expect(store.history.entries.length).toBe(entries + 1);
    const moved = layout().nodes.find((n) => n.id === node.id)!;
    expect(moved.x).toBeCloseTo(node.x + 6);
    // Border nodes stay on their side.
    expect(moved.y).toBeCloseTo(node.y);
  });

  it('deleting a divider merges panels and drops dividers left hanging', () => {
    const { store, pageId, live, layout } = setup();
    store.run(splitPanelGrid, { pageId, panelId: layout().panels[0]!.id, axis: 'rows', ratios: [1, 1, 1] });
    const middle = [...layout().panels].sort((a, b) => a.seed.y - b.seed.y)[1]!;
    store.run(splitPanel, { pageId, through: middle.seed, direction: { x: 0, y: 1 } });
    expect(layout().panels).toHaveLength(4);
    // Remove the top horizontal divider: the vertical one now hangs from nothing at its top.
    const top = [...layout().edges]
      .filter((e) => {
        const [a, b] = [e.a, e.b].map((id) => layout().nodes.find((n) => n.id === id)!);
        return Math.abs(a!.y - b!.y) < 0.01;
      })
      .sort(
        (x, y) => layout().nodes.find((n) => n.id === x.a)!.y - layout().nodes.find((n) => n.id === y.a)!.y,
      )[0]!;
    const { removed } = store.run(removeDividers, { pageId, edgeIds: [top.id] });
    expect(removed).toHaveLength(2);
    expect(layout().panels).toHaveLength(2);
    expect(validateLayout(layout(), live)).toEqual([]);
  });

  it('merges two adjacent panels and refuses ones that do not touch', () => {
    const { store, pageId, layout } = setup();
    store.run(splitPanelGrid, { pageId, panelId: layout().panels[0]!.id, axis: 'rows', ratios: [1, 1, 1] });
    const [a, b, c] = [...layout().panels].sort((x, y) => x.seed.y - y.seed.y);
    expect(() => store.run(mergePanels, { pageId, panelIds: [a!.id, c!.id] })).toThrow(/share/);
    store.run(mergePanels, { pageId, panelIds: [a!.id, b!.id] });
    expect(layout().panels).toHaveLength(2);
    expect(layout().panels.map((p) => p.id)).toContain(c!.id);
  });

  it('styles panels and sets divider gutters', () => {
    const { store, pageId, live, layout, shapes } = setup();
    const { edgeId } = store.run(splitPanel, {
      pageId,
      through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
      direction: { x: 1, y: 0 },
    });
    const ids = layout().panels.map((p) => p.id);
    store.run(updatePanels, {
      pageId,
      panelIds: ids,
      patch: {
        border: { width: 1.5, dash: [2, 1] },
        cornerRadius: 3,
        fill: { type: 'color', color: '#ffeeaa' },
      },
    });
    for (const p of layout().panels) {
      expect(p.border).toMatchObject({ width: 1.5, dash: [2, 1] });
      expect(p.cornerRadius).toBe(3);
    }
    const area = () => shapes().reduce((s, x) => s + polygonArea(x.polygon), 0);
    const before = area();
    store.run(setDividerGutter, { pageId, edgeIds: [edgeId], gutter: 10 });
    expect(layout().edges[0]!.gutter).toBe(10);
    expect(area()).toBeCloseTo(before - (10 - layout().gutter) * live.width, 2);
    store.run(setDividerGutter, { pageId, edgeIds: [edgeId], gutter: null });
    expect(layout().edges[0]!.gutter).toBeUndefined();
  });
});
