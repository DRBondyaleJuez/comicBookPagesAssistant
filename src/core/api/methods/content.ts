/** What goes in panels and on the page: images, lettering, shapes. */
import { z } from 'zod';
import { newBalloon } from '../../balloons';
import {
  addElements,
  createGroup,
  dissolveGroup,
  linkBalloons,
  removeElements as removeElementsCommand,
  reorderElements,
  setBalloonTails,
  setContainment,
  setFill as setFillCommand,
  setImageAdjustments,
  setImageFill as setImageFillCommand,
  transformElements,
  updateBalloons,
  updateElement as updateElementCommand,
  updateImageFill,
  updateText,
} from '../../commands';
import { boundingBox } from '../../geometry/vec';
import { containImage, coverImage, regularPolygon } from '../../geometry';
import { createAdjustment } from '../../imaging';
import { computePanels } from '../../layout';
import { PANEL_POSITIONS, letteringArea, pageReading, placeInPanel } from '../../lettering';
import {
  AdjustmentTypeSchema,
  BalloonKindSchema,
  BurstSchema,
  ColorSchema,
  ContainmentSchema,
  FillSchema,
  StrokeSchema,
  balloonHasTails,
  cloneTextStyle,
  createImageElement,
  createImageFill,
  createShapeElement,
  createTextElement,
  findElement,
  getPage,
  type Element,
  type ElementId,
  type ImageFill,
  type PageId,
  type PanelId,
  type Point,
  type Project,
  type Rect,
} from '../../model';
import { newSfx } from '../../sfx';
import { fitText } from '../../text';
import { describeElement } from '../describe';
import { ApiError } from '../errors';
import { elementId, fillTarget, framing, imageSource, mm, pageId, panelId, point, size } from '../fields';
import {
  elementById,
  fillTargetOf,
  imageTargetOf,
  pageOfElement,
  pageOfPanel,
  requirePage,
  samePage,
} from '../resolve';
import { action, type ActionContext } from '../types';

/** Where new lettering goes: in a panel at a named position, or at exact mm on a page. */
const placement = {
  panelId: panelId.optional().describe('The panel it belongs to. Give this, or pageId with x and y.'),
  pageId: pageId.optional(),
  position: z
    .enum(PANEL_POSITIONS)
    .default('auto')
    .describe('Where in the panel. "auto" takes the next free spot in reading order.'),
  x: mm.optional().describe('Left edge in mm; with y, replaces position.'),
  y: mm.optional().describe('Top edge in mm.'),
};

interface Placement {
  panelId?: PanelId;
  pageId?: PageId;
  position: (typeof PANEL_POSITIONS)[number];
  x?: number;
  y?: number;
}

/** The page and panel for new lettering, with the panel's outline. */
function siteOf(project: Project, at: Placement) {
  if (!at.panelId && !at.pageId) {
    throw new ApiError('invalid-input', 'Say where it goes', 'Give a panelId, or a pageId with x and y.');
  }
  if (!at.panelId && (at.x === undefined || at.y === undefined)) {
    throw new ApiError('invalid-input', 'On a page, give x and y', 'Or give a panelId and a position.');
  }
  const id = at.panelId ? pageOfPanel(project, at.panelId) : requirePage(project, at.pageId!).id;
  const page = project.pages[id]!;
  const shape = at.panelId
    ? computePanels(page.layout, project.settings).find((p) => p.id === at.panelId)
    : undefined;
  return { pageId: id, page, polygon: shape?.polygon ?? null };
}

function spotFor(
  project: Project,
  at: Placement,
  site: ReturnType<typeof siteOf>,
  box: { width: number; height: number },
): Point {
  let spot: Point = { x: 0, y: 0 };
  if (site.polygon) {
    const reading = pageReading(site.page, project.settings);
    const taken: Rect[] = reading.lettering
      .filter((id) => reading.panelOf.get(id) === at.panelId)
      .map((id) => findElement(site.page.elements as Element[], id)!.element);
    spot = placeInPanel(site.polygon, box, at.position, project.settings.readingDirection, taken);
  }
  return { x: at.x ?? spot.x, y: at.y ?? spot.y };
}

const added = (project: Project, r: { pageId: PageId; elementId: ElementId }) => {
  const page = getPage(project, r.pageId)!;
  const e = findElement(page.elements, r.elementId)!.element;
  return { element: describeElement(project, e, pageReading(page, project.settings).panelOf.get(e.id)) };
};

type Framing = { [K in keyof typeof framing]?: z.output<(typeof framing)[K]> };

/** The frame an image target fills, for fitting a whole image into it. */
function frameOf(project: Project, id: string): Rect {
  const { pageId, target } = imageTargetOf(project, id);
  const { settings } = project;
  if (target.kind === 'background') {
    const { bleed, width, height } = settings;
    return { x: -bleed, y: -bleed, width: width + bleed * 2, height: height + bleed * 2 };
  }
  if (target.kind === 'panel') {
    const shape = computePanels(project.pages[pageId]!.layout, settings).find((p) => p.id === target.id)!;
    return boundingBox(shape.polygon);
  }
  return elementById(project, target.id).element;
}

/** Applies framing options to an image in a target. */
function reframe(ctx: ActionContext, id: string, { fit, ...options }: Framing) {
  const { pageId, target } = imageTargetOf(ctx.project, id);
  if (fit) {
    const fill = imageIn(ctx.project, id);
    const asset = ctx.project.assets[fill.assetId];
    if (asset) {
      const next = fit === 'contain' ? containImage(fill, asset, frameOf(ctx.project, id)) : coverImage(fill);
      const { offsetX, offsetY, scale } = next;
      ctx.tx.run(updateImageFill, { pageId, target, patch: { offsetX, offsetY, scale } });
    }
  }
  const patch = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  if (Object.keys(patch).length) ctx.tx.run(updateImageFill, { pageId, target, patch });
}

function imageIn(project: Project, id: string): ImageFill {
  const { pageId, target } = imageTargetOf(project, id);
  const page = project.pages[pageId]!;
  if (target.kind === 'image') {
    const e = elementById(project, target.id).element;
    if (e.type === 'image') return e.image;
  } else {
    const fill =
      target.kind === 'background'
        ? page.background
        : target.kind === 'panel'
          ? page.layout.panels.find((p) => p.id === target.id)!.fill
          : (elementById(project, target.id).element as Extract<Element, { type: 'shape' }>).fill;
    if (fill.type === 'image') return fill.image;
  }
  throw new ApiError(
    'no-image',
    `${id} does not show an image`,
    'Place one with setPanelImage or setImageFill.',
  );
}

/** Puts an image in a frame, keeping the framing of the one it replaces. */
function placeImage(ctx: ActionContext, id: string, source: string, options: Framing) {
  const { pageId, target } = imageTargetOf(ctx.project, id);
  const assetId = ctx.image(source);
  ctx.tx.run(setImageFillCommand, { pageId, target, image: createImageFill(assetId) });
  reframe(ctx, id, options);
  return assetId;
}

const textFields = {
  text: z.string().max(20000),
  style: z
    .string()
    .optional()
    .describe('A project text style by name, such as "Dialogue", "Caption" or "SFX".'),
};

function styleNamed(project: Project, name: string) {
  const style = project.textStyles.find((s) => s.id === name || s.name.toLowerCase() === name.toLowerCase());
  if (style) return style;
  const names = project.textStyles.map((s) => s.name).join(', ');
  throw new ApiError('not-found', `There is no text style called "${name}"`, `This project has: ${names}.`);
}

const SHAPES = ['rect', 'ellipse', 'polygon', 'star'] as const;

export const contentActions = {
  addAsset: action({
    summary: 'Adds an image to the library without placing it. The same file is never stored twice.',
    returns: '{ assetId, name, width, height }',
    input: z.strictObject({ image: imageSource, name: z.string().trim().min(1).max(200).optional() }),
    images: ['image'],
    label: 'Import image',
    run: (ctx, { image, name }) => {
      const assetId = ctx.image(image, name);
      const asset = ctx.project.assets[assetId]!;
      return { assetId, name: asset.name, width: asset.width, height: asset.height };
    },
  }),

  setPanelImage: action({
    summary: 'Puts an image in a panel, filling it, or takes it out with image: null.',
    returns: '{ panelId, assetId }',
    input: z.strictObject({ panelId, image: imageSource.nullable(), ...framing }),
    images: ['image'],
    label: ({ image }) => (image === null ? 'Remove image' : 'Place image'),
    run: (ctx, { panelId, image, ...options }) => {
      if (image === null) {
        const { pageId, target } = imageTargetOf(ctx.project, panelId);
        ctx.tx.run(setImageFillCommand, { pageId, target, image: null });
        return { panelId, assetId: null };
      }
      return { panelId, assetId: placeImage(ctx, panelId, image, options) };
    },
  }),

  setImageFill: action({
    summary:
      'Moves, zooms, rotates, flips or fades the image in a panel, shape, floating image or page background, and can place a new image there first.',
    returns: '{ target, image }, the framing now in use',
    input: z.strictObject({ target: fillTarget, image: imageSource.optional(), ...framing }),
    images: ['image'],
    label: ({ image }) => (image ? 'Place image' : 'Adjust image'),
    run: (ctx, { target, image, ...options }) => {
      if (image) placeImage(ctx, target, image, options);
      else reframe(ctx, target, options);
      const { adjustments: _, ...now } = imageIn(ctx.project, target);
      return { target, image: JSON.parse(JSON.stringify(now)) as Omit<ImageFill, 'adjustments'> };
    },
  }),

  addAdjustment: action({
    summary:
      'Adds a non-destructive adjustment (brightness, grayscale, halftone, color to transparent…) to a placed image. listAdjustments shows the types.',
    returns: '{ target, adjustments: [{ id, type, params }] }',
    input: z.strictObject({
      target: fillTarget,
      type: AdjustmentTypeSchema,
      params: z
        .record(z.string(), z.unknown())
        .default({})
        .describe('Parameters by key; the rest use their defaults.'),
      replace: z.boolean().default(false).describe('Remove the image’s other adjustments first.'),
    }),
    label: 'Adjust image',
    run: (ctx, { target, type, params, replace }) => {
      const fill = imageIn(ctx.project, target);
      const before = replace ? [] : (JSON.parse(JSON.stringify(fill.adjustments)) as typeof fill.adjustments);
      const adjustment = createAdjustment(type, params as Parameters<typeof createAdjustment>[1]);
      const adjustments = [...before, adjustment];
      ctx.tx.run(setImageAdjustments, { ...imageTargetOf(ctx.project, target), adjustments });
      return { target, adjustments: adjustments.map(({ id, type, params }) => ({ id, type, params })) };
    },
  }),

  removeAdjustments: action({
    summary: 'Removes adjustments from an image: the ones named, or all of them.',
    returns: '{ target, left }, how many are left',
    input: z.strictObject({ target: fillTarget, adjustmentIds: z.array(z.string()).optional() }),
    label: 'Adjust image',
    run: (ctx, { target, adjustmentIds }) => {
      const fill = imageIn(ctx.project, target);
      const left = adjustmentIds
        ? (JSON.parse(JSON.stringify(fill.adjustments)) as typeof fill.adjustments).filter(
            (a) => !adjustmentIds.includes(a.id),
          )
        : [];
      ctx.tx.run(setImageAdjustments, { ...imageTargetOf(ctx.project, target), adjustments: left });
      return { target, left: left.length };
    },
  }),

  setFill: action({
    summary:
      'Fills panels, elements or page backgrounds with a color, a gradient, a screentone or nothing. For images use setImageFill.',
    returns: '{ targets }',
    input: z.strictObject({ targets: z.array(fillTarget).min(1), fill: FillSchema }),
    label: 'Change fill',
    run: (ctx, { targets, fill }) => {
      for (const id of targets) {
        const { pageId, target } = fillTargetOf(ctx.project, id);
        ctx.tx.run(setFillCommand, { pageId, targets: [target], fill });
      }
      return { targets };
    },
  }),

  addText: action({
    summary:
      'Adds a text box to a panel or at a point on the page. With no width the box fits the text; with one the text wraps.',
    returns: '{ pageId, elementId, element }',
    input: z.strictObject({
      ...textFields,
      ...placement,
      width: size.optional().describe('Wrap the text at this width, in mm.'),
      containment: ContainmentSchema.optional().describe(
        '"float" sits above the panels, "contain" stays inside its panel, "clip" is cut by the panel’s edge.',
      ),
    }),
    label: 'Add text',
    run: (ctx, input) => {
      const { project } = ctx;
      const site = siteOf(project, input);
      const def = input.style
        ? styleNamed(project, input.style)
        : (project.textStyles.find((s) => s.name.toLowerCase() === 'dialogue') ?? project.textStyles[0]);
      const e = createTextElement({ x: 0, y: 0, width: 1, height: 1 }, input.text, {
        ...(def ? { style: cloneTextStyle(def.style), styleId: def.id } : {}),
        containment: input.containment ?? project.containmentDefaults.text ?? 'float',
      });
      const line = fitText(e.text, e.style, { width: 1, height: 1 }, 'autoWidth');
      const room = site.polygon ? letteringArea(site.polygon).width : Infinity;
      const width = input.width ?? (line.width > room ? room : undefined);
      e.autoFit = width === undefined ? 'autoWidth' : 'growBox';
      const box = width === undefined ? line : fitText(e.text, e.style, { width, height: 1 }, 'growBox');
      Object.assign(e, { width: box.width, height: box.height }, spotFor(project, input, site, box));
      ctx.tx.run(addElements, { pageId: site.pageId, elements: [e] });
      return { pageId: site.pageId, elementId: e.id };
    },
    report: added,
  }),

  addBalloon: action({
    summary:
      'Adds a balloon or caption sized around its text, in a panel (at a named position, or the next free spot) or at a point on the page.',
    returns: '{ pageId, elementId, element }',
    input: z.strictObject({
      text: textFields.text,
      kind: BalloonKindSchema.default('speech'),
      speaker: z.string().max(200).optional().describe('Who says it; used by the script tools, not drawn.'),
      ...placement,
      containment: ContainmentSchema.optional().describe(
        '"float" sits above the panels, "contain" stays inside its panel, "clip" is cut by the panel’s edge. Default: the project’s choice for this kind.',
      ),
      tailTarget: point
        .nullable()
        .optional()
        .describe('What the tail points at (the speaker’s mouth), in mm; null for no tail.'),
      linkTo: elementId.optional().describe('Another balloon to join with a bridge, for continued speech.'),
    }),
    label: 'Add balloon',
    run: (ctx, input) => {
      const { project } = ctx;
      const site = siteOf(project, input);
      const e = newBalloon(project, input.kind, { x: 0, y: 0 }, input.text);
      Object.assign(e, spotFor(project, input, site, e));
      if (input.containment) e.containment = input.containment;
      if (input.speaker) e.speaker = input.speaker;
      if (input.tailTarget === null) e.tails = [];
      else if (e.tails.length) {
        const bottom = e.y + e.height;
        const floor = site.polygon ? letteringArea(site.polygon) : null;
        const rtl = project.settings.readingDirection === 'rtl';
        const tip = input.tailTarget ?? {
          x: e.x + e.width / 2 + (rtl ? 6 : -6),
          y: Math.max(bottom + 3, Math.min(bottom + 12, floor ? floor.y + floor.height : Infinity)),
        };
        e.tails = e.tails.map((t, i) => (i === 0 ? { ...t, tip } : t));
      } else if (input.tailTarget && !balloonHasTails(e.kind)) {
        throw new ApiError('no-tails', `${e.kind} balloons have no tail`, 'Leave out tailTarget.');
      }
      ctx.tx.run(addElements, { pageId: site.pageId, elements: [e] });
      if (input.linkTo) {
        ctx.tx.run(linkBalloons, { pageId: site.pageId, id: e.id, to: input.linkTo });
      }
      return { pageId: site.pageId, elementId: e.id };
    },
    report: added,
  }),

  addSfx: action({
    summary: 'Adds a sound effect in big drawn letters.',
    returns: '{ pageId, elementId, element }',
    input: z.strictObject({
      text: z.string().min(1).max(200),
      ...placement,
      position: placement.position.default('center'),
      height: size.optional().describe('Letter height in mm. Default: about a third of the panel.'),
      rotation: z.number().finite().default(0),
      color: ColorSchema.optional().describe('Letter color as #rrggbb; setFill can give them a gradient.'),
    }),
    label: 'Add sound effect',
    run: (ctx, input) => {
      const { project } = ctx;
      const site = siteOf(project, input);
      const area = site.polygon ? letteringArea(site.polygon) : null;
      const e = newSfx(
        { x: 0, y: 0 },
        input.text,
        input.height ?? (area ? Math.min(22, area.height / 3) : 22),
      );
      if (area && input.height === undefined && e.width > area.width * 0.9) {
        const k = (area.width * 0.9) / e.width;
        e.width *= k;
        e.height *= k;
      }
      Object.assign(e, spotFor(project, input, site, e));
      e.rotation = input.rotation;
      if (input.color) e.fill = { type: 'color', color: input.color };
      ctx.tx.run(addElements, { pageId: site.pageId, elements: [e] });
      return { pageId: site.pageId, elementId: e.id };
    },
    report: added,
  }),

  addShape: action({
    summary:
      'Adds a rectangle, ellipse, regular polygon or burst. With actsAsPanel it is an image frame over the layout.',
    returns: '{ pageId, elementId, element }',
    input: z.strictObject({
      pageId,
      shape: z.enum(SHAPES).default('rect'),
      x: mm,
      y: mm,
      width: size,
      height: size,
      rotation: z.number().finite().default(0),
      sides: z.number().int().min(3).max(24).default(6).describe('Corners of a polygon.'),
      burst: BurstSchema.optional().describe('Spikes of a star.'),
      fill: FillSchema.optional(),
      stroke: StrokeSchema.partial().optional(),
      cornerRadius: z.number().min(0).default(0),
      actsAsPanel: z.boolean().default(false),
    }),
    label: 'Add shape',
    run: (ctx, input) => {
      requirePage(ctx.project, input.pageId);
      const e = createShapeElement(input, input.shape, {
        rotation: input.rotation,
        cornerRadius: input.cornerRadius,
        actsAsPanel: input.actsAsPanel,
        ...(input.shape === 'polygon' ? { points: regularPolygon(input.sides) } : {}),
        ...(input.shape === 'star'
          ? { burst: input.burst ?? { points: 12, innerRadius: 0.6, jitter: 0.2 } }
          : {}),
        ...(input.fill ? { fill: input.fill } : {}),
      });
      Object.assign(e.stroke, input.stroke);
      ctx.tx.run(addElements, { pageId: input.pageId, elements: [e] });
      return { pageId: input.pageId, elementId: e.id };
    },
    report: added,
  }),

  addImage: action({
    summary: 'Adds a floating image on top of the panels. Give one side and the other keeps its proportions.',
    returns: '{ pageId, elementId, element }',
    input: z.strictObject({
      pageId,
      image: imageSource,
      x: mm,
      y: mm,
      width: size.optional(),
      height: size.optional(),
      rotation: z.number().finite().default(0),
    }),
    images: ['image'],
    label: 'Place image',
    run: (ctx, input) => {
      requirePage(ctx.project, input.pageId);
      const asset = ctx.project.assets[ctx.image(input.image)]!;
      const ratio = asset.width / asset.height;
      const width = input.width ?? (input.height ? input.height * ratio : ctx.project.settings.width / 2);
      const height = input.height ?? width / ratio;
      const e = createImageElement({ x: input.x, y: input.y, width, height }, asset, {
        rotation: input.rotation,
      });
      ctx.tx.run(addElements, { pageId: input.pageId, elements: [e] });
      return { pageId: input.pageId, elementId: e.id };
    },
    report: added,
  }),

  updateElement: action({
    summary:
      'Changes an element: its box, rotation, opacity, name, visibility, and for lettering its text, style, speaker, kind, tail and containment.',
    returns: '{ pageId, elementId, element }',
    input: z.strictObject({
      elementId,
      x: mm.optional(),
      y: mm.optional(),
      width: size.optional(),
      height: size.optional(),
      rotation: z.number().finite().optional(),
      opacity: z.number().min(0).max(1).optional(),
      name: z.string().max(200).optional(),
      visible: z.boolean().optional(),
      locked: z.boolean().optional(),
      order: z.enum(['forward', 'backward', 'front', 'back']).optional(),
      text: textFields.text.optional(),
      style: textFields.style,
      fontSize: z.number().positive().max(1000).optional().describe('Points.'),
      kind: BalloonKindSchema.optional(),
      speaker: z.string().max(200).nullable().optional(),
      tailTarget: point.nullable().optional(),
      containment: ContainmentSchema.optional(),
    }),
    label: 'Edit element',
    run: (ctx, input) => {
      const id = input.elementId;
      const { pageId, element } = elementById(ctx.project, id);
      const ids = [id];
      const isText = element.type === 'text' || element.type === 'balloon';
      const only = (ok: boolean, field: string, what: string) => {
        if (!ok) throw new ApiError('wrong-type', `${field} is only for ${what}; ${id} is a ${element.type}`);
      };
      const { text, style, fontSize, kind, speaker, tailTarget, containment } = input;
      if (text !== undefined && element.type === 'sfx') {
        ctx.tx.dispatch({ type: 'sfx.update', payload: { pageId, ids, patch: { text } } });
      } else if (text !== undefined || style !== undefined || fontSize !== undefined) {
        only(isText, 'Text', 'text, balloons and sound effects');
        ctx.tx.run(updateText, {
          pageId,
          ids,
          patch: {
            ...(text !== undefined ? { text } : {}),
            ...(style !== undefined ? { styleId: styleNamed(ctx.project, style).id } : {}),
            ...(fontSize !== undefined ? { style: { fontSize } } : {}),
          },
        });
      }
      if (kind !== undefined || speaker !== undefined) {
        only(element.type === 'balloon', 'A kind or speaker', 'balloons');
        ctx.tx.run(updateBalloons, {
          pageId,
          ids,
          patch: { ...(kind ? { kind } : {}), ...(speaker !== undefined ? { speaker } : {}) },
        });
      }
      const { x, y, width, height, rotation } = input;
      if ([x, y, width, height, rotation].some((v) => v !== undefined)) {
        ctx.tx.run(transformElements, { pageId, changes: [{ id, x, y, width, height, rotation }] });
      }
      if (tailTarget !== undefined) {
        only(element.type === 'balloon', 'A tail', 'balloons');
        const b = elementById(ctx.project, id).element as Extract<Element, { type: 'balloon' }>;
        const first = b.tails[0] ?? { baseWidth: b.kind === 'thought' ? 4 : 6, bend: 0 };
        const rest = b.tails.slice(1).map((t) => ({ ...t, tip: { ...t.tip } }));
        const { baseWidth, bend } = first;
        const tails = tailTarget === null ? [] : [{ baseWidth, bend, tip: tailTarget }, ...rest];
        ctx.tx.run(setBalloonTails, { pageId, id, tails });
      }
      if (containment) ctx.tx.run(setContainment, { pageId, ids, containment });
      const { opacity, name, visible, locked, order } = input;
      const patch = Object.fromEntries(
        Object.entries({ opacity, name, visible, locked }).filter(([, v]) => v !== undefined),
      );
      if (Object.keys(patch).length) ctx.tx.run(updateElementCommand, { pageId, ids, patch });
      if (order) ctx.tx.run(reorderElements, { pageId, ids, to: order });
      return { pageId, elementId: id };
    },
    report: added,
  }),

  removeElements: action({
    summary: 'Deletes elements (balloons, text, shapes, floating images…). They must be on one page.',
    returns: '{ pageId, removed }',
    input: z.strictObject({ elementIds: z.array(elementId).min(1) }),
    label: ({ elementIds }) =>
      elementIds.length > 1 ? `Delete ${elementIds.length} elements` : 'Delete element',
    run: (ctx, { elementIds }) => {
      const pageId = samePage(ctx.project, elementIds, pageOfElement);
      ctx.tx.run(removeElementsCommand, { pageId, ids: elementIds });
      return { pageId, removed: new Set(elementIds).size };
    },
  }),

  groupElements: action({
    summary: 'Groups elements so they move together. They must be on one page.',
    returns: '{ pageId, groupId }',
    input: z.strictObject({
      elementIds: z.array(elementId).min(1),
      name: z.string().max(200).optional(),
    }),
    label: 'Group',
    run: (ctx, { elementIds, name }) => {
      const pageId = samePage(ctx.project, elementIds, pageOfElement);
      const { id } = ctx.tx.run(createGroup, { pageId, ids: elementIds, name });
      return { pageId, groupId: id };
    },
  }),

  ungroupElements: action({
    summary: 'Takes groups apart; their elements stay where they are.',
    returns: '{ pageId, elementIds }',
    input: z.strictObject({ groupIds: z.array(elementId).min(1) }),
    label: 'Ungroup',
    run: (ctx, { groupIds }) => {
      const pageId = samePage(ctx.project, groupIds, pageOfElement);
      const { ids } = ctx.tx.run(dissolveGroup, { pageId, ids: groupIds });
      return { pageId, elementIds: ids };
    },
  }),

  runCommand: action({
    summary:
      'Runs any low-level document command, for what the other methods do not cover. describeCommand lists them and their payloads.',
    returns: '{ result }, whatever the command returns',
    input: z.strictObject({ type: z.string(), payload: z.unknown() }),
    label: ({ type }) => `Run ${type}`,
    run: (ctx, command) => ({
      result: ctx.tx.dispatch({ type: command.type, payload: command.payload }) ?? null,
    }),
  }),
};
