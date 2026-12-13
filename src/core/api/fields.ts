/** Input fields shared by several methods, with the descriptions agents read. */
import { z } from 'zod';
import {
  AssetIdSchema,
  BlendModeSchema,
  ChapterIdSchema,
  EdgeIdSchema,
  ElementIdSchema,
  ImageFadeSchema,
  NodeIdSchema,
  PageIdSchema,
  PanelIdSchema,
  PointSchema,
} from '../model';

/** Positions and sizes are mm from the trim's top-left corner. */
export const mm = z.number().finite();
export const size = z.number().finite().positive();

export const pageId = PageIdSchema.describe('A page id (pg_…), from getProject.');
export const panelId = PanelIdSchema.describe('A panel id (pnl_…), from describeLayout.');
export const chapterId = ChapterIdSchema.describe('A chapter id (chp_…), from getProject.');
export const elementId = ElementIdSchema.describe('An element id (el_…), from getPage or findElements.');
export const nodeId = NodeIdSchema.describe('A node id (nd_…): a divider’s end, from describeLayout.');
export const dividerId = EdgeIdSchema.describe('A divider id (ed_…), from describeLayout.');
export const point = PointSchema.describe('A point in mm from the trim’s top-left corner.');

export const imageSource = z
  .string()
  .min(1)
  .describe(
    'An image already in the library (ast_…), a data: URL, a web address or, in the CLI and the MCP server, a file path. New images are added to the library.',
  );

export const fillTarget = z
  .union([PanelIdSchema, ElementIdSchema, PageIdSchema])
  .describe('The id of a panel, an element, or a page (meaning its background).');

/** How an image sits in its frame. Everything left out keeps its value. */
export const framing = {
  fit: z
    .enum(['cover', 'contain'])
    .optional()
    .describe('Start again from filling the frame ("cover") or from showing the whole image ("contain").'),
  offsetX: mm.optional().describe('Shift right, as a share of the frame’s width (0.5 = half the frame).'),
  offsetY: mm.optional().describe('Shift down, as a share of the frame’s height.'),
  scale: z.number().min(0.05).max(40).optional().describe('1 just fills the frame; 2 is twice as close.'),
  rotation: z.number().finite().optional().describe('Degrees, clockwise.'),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  blendMode: BlendModeSchema.optional(),
  fade: ImageFadeSchema.nullable()
    .optional()
    .describe(
      'A transparency gradient over the frame (alpha 1 shows the image, 0 hides it); null removes it.',
    ),
};

export const isAssetId = (source: string) => AssetIdSchema.safeParse(source).success;
