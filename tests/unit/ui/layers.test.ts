import { describe, expect, it } from 'vitest';
import {
  createGroupElement,
  createProject,
  createShapeElement,
  createTextElement,
  orderedPageIds,
  type Page,
} from '@core/model';
import {
  ancestorsOf,
  dropPosition,
  dropTarget,
  elementLabel,
  layerRows,
  type LayerRow,
} from '../../../src/ui/lib/layers';

function setup() {
  const project = createProject({ name: 'Layers' });
  const page = project.pages[orderedPageIds(project)[0]!]!;
  const a = createShapeElement({ x: 0, y: 0, width: 5, height: 5 });
  const b = createShapeElement({ x: 0, y: 0, width: 5, height: 5 }, 'ellipse', { name: 'Moon' });
  const c = createTextElement({ x: 0, y: 0, width: 5, height: 5 }, 'Meanwhile,\nat the docks…', { name: '' });
  const group = createGroupElement([a, b]);
  const below = createShapeElement({ x: 0, y: 0, width: 5, height: 5 }, 'rect', { zLayer: 'below' });
  page.elements.push(group, c, below);
  return { page: page as Page, a, b, c, group, below };
}

const keys = (rows: LayerRow[]) => rows.map((r) => r.key);

describe('layers list', () => {
  it('lists the stack top first, with sections, panels and background', () => {
    const { page, c, group, below } = setup();
    const rows = layerRows(page, new Set());
    expect(keys(rows)).toEqual([
      'section:above',
      c.id,
      group.id,
      'section:panels',
      ...page.layout.panels.map((p) => p.id),
      'section:below',
      below.id,
      'background',
    ]);
  });

  it('expands groups and collapses sections', () => {
    const { page, a, b, group } = setup();
    const rows = layerRows(page, new Set([group.id]), new Set(['panels', 'below']));
    const g = rows.findIndex((r) => r.key === group.id);
    expect(keys(rows).slice(g, g + 3)).toEqual([group.id, b.id, a.id]);
    expect(rows.find((r) => r.key === b.id)).toMatchObject({ depth: 2, parentId: group.id });
    expect(rows.some((r) => r.kind === 'panel')).toBe(false);
  });

  it('names elements from their content', () => {
    const { a, b, c, group } = setup();
    expect(elementLabel(a)).toBe('Rectangle');
    expect(elementLabel(b)).toBe('Moon');
    expect(elementLabel(c)).toBe('Meanwhile, at the docks…');
    expect(elementLabel(group)).toBe('Group');
  });

  it('finds ancestors', () => {
    const { page, a, group } = setup();
    expect(ancestorsOf(page.elements, a.id)).toEqual([group.id]);
    expect(ancestorsOf(page.elements, group.id)).toEqual([]);
  });

  it('turns drops into place targets', () => {
    const { page, a, b, c, group } = setup();
    const rows = layerRows(page, new Set([group.id]));
    const row = (id: string) => rows.find((r) => r.key === id)!;

    expect(dropPosition(row(c.id), 0.2)).toBe('before');
    expect(dropPosition(row(group.id), 0.5)).toBe('inside');
    expect(dropPosition(row('section:panels'), 0.5)).toBeNull();

    expect(dropTarget(row(c.id), 'before', [a.id])).toEqual({
      groupId: null,
      anchor: { id: c.id, side: 'above' },
    });
    expect(dropTarget(row(b.id), 'after', [c.id])).toEqual({
      groupId: group.id,
      anchor: { id: b.id, side: 'below' },
    });
    expect(dropTarget(row(group.id), 'inside', [c.id])).toEqual({ groupId: group.id });
    expect(dropTarget(row(group.id), 'after', [c.id])).toEqual({ groupId: group.id });
    expect(dropTarget(row('section:below'), 'inside', [c.id])).toEqual({ groupId: null, zLayer: 'below' });
    expect(dropTarget(row(c.id), 'before', [c.id])).toBeNull();
  });
});
