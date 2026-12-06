import { describe, expect, it } from 'vitest';
import { DEFAULT_SNAP, snapMovingBox, snapTargets, type SnapContext } from '@canvas/tools/snapping';
import { createProject, createShapeElement, orderedPageIds, type Project } from '@core/model';

function setup(): { project: Project; ctx: SnapContext } {
  const project = createProject({ name: 'Snap' });
  const pageId = orderedPageIds(project)[0]!;
  const page = project.pages[pageId]!;
  page.elements.push(createShapeElement({ x: 100, y: 100, width: 20, height: 20 }));
  page.guides.vertical.push(50);
  const ctx: SnapContext = {
    project,
    page,
    settings: { ...DEFAULT_SNAP },
    exclude: new Set(),
    gridSpacing: null,
    guidesVisible: true,
  };
  return { project, ctx };
}

describe('snapping targets', () => {
  it('collects page, guide and element lines', () => {
    const { ctx } = setup();
    const targets = snapTargets(ctx);
    expect(targets.some((t) => t.source === 'guide' && t.axis === 'x' && t.value === 50)).toBe(true);
    expect(targets.some((t) => t.source === 'element' && t.value === 110)).toBe(true);
    expect(targets.some((t) => t.source === 'page' && t.axis === 'x' && t.value === 0)).toBe(true);
  });

  it('respects the switches and hidden guides', () => {
    const { ctx } = setup();
    expect(snapTargets({ ...ctx, settings: { ...DEFAULT_SNAP, enabled: false } })).toEqual([]);
    expect(snapTargets({ ...ctx, guidesVisible: false }).some((t) => t.source === 'guide')).toBe(false);
    const noElements = snapTargets({ ...ctx, settings: { ...DEFAULT_SNAP, elements: false } });
    expect(noElements.some((t) => t.source === 'element')).toBe(false);
  });

  it('skips the elements being moved', () => {
    const { ctx } = setup();
    const id = ctx.page.elements[0]!.id;
    expect(snapTargets({ ...ctx, exclude: new Set([id]) }).some((t) => t.source === 'element')).toBe(false);
  });

  it('snaps within the screen threshold, scaled by zoom', () => {
    const { ctx } = setup();
    const targets = snapTargets({ ...ctx, settings: { ...DEFAULT_SNAP, page: false, elements: false } });
    const box = { x: 51, y: 300, width: 10, height: 10 };
    // 1 mm away: 4 px at zoom 4 snaps, 10 px at zoom 10 does not.
    expect(snapMovingBox(box, targets, ctx, 4).dx).toBeCloseTo(-1);
    expect(snapMovingBox(box, targets, ctx, 10).dx).toBe(0);
  });

  it('adds grid lines when the grid is shown', () => {
    const { ctx } = setup();
    const grid = {
      ...ctx,
      settings: { ...DEFAULT_SNAP, page: false, elements: false, guides: false },
      gridSpacing: 10,
    };
    const r = snapMovingBox({ x: 21, y: 39, width: 5, height: 5 }, snapTargets(grid), grid, 4);
    expect(r.dx).toBeCloseTo(-1);
    expect(r.dy).toBeCloseTo(1);
  });
});
