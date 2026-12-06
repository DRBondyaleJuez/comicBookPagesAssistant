import { z } from 'zod';
import type { Draft } from 'immer';
import {
  BezierHandlesSchema,
  BlendModeSchema,
  BurstSchema,
  ElementIdSchema,
  FillSchema,
  PageIdSchema,
  PointSchema,
  ShadowSchema,
  StrokeSchema,
  findElement,
  refitGroups,
  type Element,
  type ShapeElement,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

function requireShape(elements: Draft<Element>[], id: string): Draft<ShapeElement> {
  const found = findElement(elements as Element[], id);
  if (!found) throw new CommandError('not-found', `Element ${id} does not exist`);
  if (found.element.type !== 'shape') throw new CommandError('not-shape', `Element ${id} is not a shape`);
  return found.element as Draft<ShapeElement>;
}

export const updateShapes = defineCommand({
  type: 'shape.update',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    patch: z.object({
      fill: FillSchema.optional(),
      stroke: StrokeSchema.partial().optional(),
      cornerRadius: z.number().finite().nonnegative().optional(),
      blendMode: BlendModeSchema.optional(),
      shadow: ShadowSchema.nullable().optional(),
      knockout: z.boolean().optional(),
      actsAsPanel: z.boolean().optional(),
      burst: BurstSchema.partial().optional(),
      closed: z.boolean().optional(),
    }),
    merge: z.string().optional(),
  }),
  label: (p) =>
    p.patch.actsAsPanel !== undefined ? 'Toggle frame' : p.ids.length > 1 ? 'Style shapes' : 'Style shape',
  mergeKey: (p) => (p.merge ? `shape.update:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, patch }) => {
    const page = requirePage(draft, pageId);
    for (const id of ids) {
      const shape = requireShape(page.elements, id);
      const { stroke, burst, ...rest } = patch;
      Object.assign(shape, rest);
      if (stroke) Object.assign(shape.stroke, stroke);
      if (burst) {
        if (shape.shape !== 'star') throw new CommandError('not-burst', 'Only bursts have spikes');
        shape.burst = { ...(shape.burst ?? { points: 12, innerRadius: 0.5, jitter: 0 }), ...burst };
      }
    }
  },
});

export const setShapeGeometry = defineCommand({
  type: 'shape.setGeometry',
  payload: z
    .object({
      pageId: PageIdSchema,
      id: ElementIdSchema,
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().finite().positive(),
      height: z.number().finite().positive(),
      points: z.array(PointSchema).min(2),
      curves: z.array(BezierHandlesSchema),
      merge: z.string().optional(),
    })
    .refine((p) => p.curves.length === 0 || p.curves.length === p.points.length, {
      message: 'Give one pair of handles per point, or none',
    }),
  label: () => 'Edit points',
  mergeKey: (p) => (p.merge ? `shape.setGeometry:${p.merge}` : undefined),
  apply: (draft, { pageId, id, x, y, width, height, points, curves }) => {
    const page = requirePage(draft, pageId);
    const shape = requireShape(page.elements, id);
    if (shape.shape !== 'polygon' && shape.shape !== 'path') {
      throw new CommandError('not-editable', 'Only polygons and paths have editable points');
    }
    Object.assign(shape, { x, y, width, height, points, curves });
    refitGroups(page.elements as Element[]);
  },
});

export const shapeCommands = [updateShapes, setShapeGeometry];
