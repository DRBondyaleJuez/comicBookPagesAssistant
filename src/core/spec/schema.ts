/**
 * The page spec: a short JSON description of a whole page. Panels are given by
 * their shares of the page and their contents, never by ids or coordinates,
 * so an agent or a person can write a page in one go.
 */
import { z } from 'zod';
import { PANEL_POSITIONS } from '../lettering/place';
import { BalloonKindSchema, ContainmentSchema } from '../model';

export const SPEC_LETTERING_KINDS = [...BalloonKindSchema.options, 'text', 'sfx'] as const;

export const SpecLetteringSchema = z.strictObject({
  text: z.string().min(1).max(20000),
  kind: z
    .enum(SPEC_LETTERING_KINDS)
    .default('speech')
    .describe('A kind of balloon, "text" for plain text or "sfx" for a sound effect in drawn letters.'),
  speaker: z.string().max(200).optional().describe('Who says it (balloons only; not drawn).'),
  containment: ContainmentSchema.optional().describe(
    '"float" sits above the panels, "contain" stays inside its panel, "clip" is cut by the panel’s edge.',
  ),
  position: z
    .enum(PANEL_POSITIONS)
    .default('auto')
    .describe('Where in the panel; "auto" takes the next free spot in reading order.'),
});
export type SpecLettering = z.output<typeof SpecLetteringSchema>;

/** What a panel holds. Anything left out stays as the panel in that place had it. */
const content = {
  description: z
    .string()
    .max(5000)
    .optional()
    .describe('What the panel should show. Empty panels display it on the canvas; "" removes it.'),
  image: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe(
      'An image to fill the panel: an id (ast_…), a data: URL, a web address or, in the CLI and the MCP server, a file path. null empties it.',
    ),
  balloons: z
    .array(SpecLetteringSchema)
    .max(100)
    .optional()
    .describe('Its balloons, text and sound effects in reading order; [] removes them.'),
};

export const SpecPanelSchema = z.strictObject(content);
export type SpecPanel = z.output<typeof SpecPanelSchema>;

const ratio = z.number().positive().max(1000);

export const SpecRowSchema = z.strictObject({
  height: ratio.default(1).describe('Height compared with the other rows: 2 is twice as tall as 1.'),
  panels: z
    .array(
      z.strictObject({
        width: ratio.default(1).describe('Width compared with the other panels in the row.'),
        ...content,
      }),
    )
    .min(1)
    .max(12)
    .describe('In reading order: from left to right, or from right to left in manga order.'),
});

const share = z.number().min(0).max(1);

export const SpecDividerSchema = z.strictObject({
  points: z
    .array(z.tuple([share, share]))
    .min(2)
    .max(50)
    .describe(
      'Corners of the line as [x, y] shares of the live area: [0, 0] is its top-left corner and [1, 1] its bottom-right. Both ends must be on the border or on another divider.',
    ),
  gutter: z.number().min(0).max(100).optional().describe('Its own gutter in mm, if not the page’s.'),
});
export type SpecDivider = z.output<typeof SpecDividerSchema>;

const SOURCES = ['template', 'rows', 'dividers'] as const;

export const PageSpecSchema = z
  .strictObject({
    rows: z.array(SpecRowSchema).min(1).max(20).optional().describe('The simple way: rows of panels.'),
    template: z
      .string()
      .min(1)
      .optional()
      .describe('Or a layout template by id or name, with the contents in "panels".'),
    dividers: z
      .array(SpecDividerSchema)
      .max(200)
      .optional()
      .describe(
        'Or the lines that divide the page, in any order, for slanted and other free layouts; with the contents in "panels".',
      ),
    panels: z
      .array(SpecPanelSchema)
      .max(200)
      .optional()
      .describe(
        'Contents in reading order for a template, for dividers or, with none of these, for the panels the page already has.',
      ),
    gutter: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe('Space between panels in mm. Default: the page’s.'),
    bleedPanels: z
      .union([z.boolean(), z.array(z.number().int().positive())])
      .optional()
      .describe(
        'Panels whose outer sides run off the page: true for all, or their numbers in reading order.',
      ),
  })
  .superRefine((spec, ctx) => {
    const given = SOURCES.filter((k) => spec[k] !== undefined);
    if (given.length > 1) {
      ctx.addIssue({ code: 'custom', message: `Use only one of ${given.join(' and ')}`, path: [given[1]!] });
    }
    if (spec.rows && spec.panels) {
      ctx.addIssue({
        code: 'custom',
        message: 'With rows, the contents go in the panels of each row',
        path: ['panels'],
      });
    }
  });
/** As written, with defaults left out. */
export type PageSpec = z.input<typeof PageSpecSchema>;
export type ParsedPageSpec = z.output<typeof PageSpecSchema>;

/** Where a spec holds images, as paths with * for "each". */
export const SPEC_IMAGES = ['rows.*.panels.*.image', 'panels.*.image'] as const;
