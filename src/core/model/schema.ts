/**
 * The document model. Every saved file, imported file and agent payload is
 * validated against these schemas. Lengths are millimetres unless noted.
 * See ROADMAP.md §3.3.
 */
import { z } from 'zod';
import { ID_PREFIX, type IdKind } from './ids';
import { ColorSchema, PointSchema, TimestampSchema } from './primitives';

export const CURRENT_SCHEMA_VERSION = 15;

const idSchema = <K extends IdKind>(kind: K) => z.templateLiteral([`${ID_PREFIX[kind]}_`, z.string().min(1)]);

export const ProjectIdSchema = idSchema('project');
export const ChapterIdSchema = idSchema('chapter');
export const PageIdSchema = idSchema('page');
export const NodeIdSchema = idSchema('node');
export const EdgeIdSchema = idSchema('edge');
export const PanelIdSchema = idSchema('panel');
export const ElementIdSchema = idSchema('element');
export const AssetIdSchema = idSchema('asset');
export const FontIdSchema = idSchema('font');
export const TemplateIdSchema = idSchema('template');
export const AdjustmentIdSchema = idSchema('adjustment');
export const ExportPresetIdSchema = idSchema('exportPreset');
export const TextStyleIdSchema = idSchema('textStyle');
export const GradientIdSchema = idSchema('gradient');

const length = z.number().finite();
const positiveLength = z.number().finite().positive();
const nonNegLength = z.number().finite().nonnegative();
const unitInterval = z.number().min(0).max(1);

// ─── Settings ──────────────────────────────────────────────────────────────

export const UnitSchema = z.enum(['mm', 'in', 'px']);
export const ReadingDirectionSchema = z.enum(['ltr', 'rtl']);
export type ReadingDirection = z.infer<typeof ReadingDirectionSchema>;

export const PaddingSchema = z.object({
  top: nonNegLength,
  bottom: nonNegLength,
  left: nonNegLength,
  right: nonNegLength,
});
export type Padding = z.infer<typeof PaddingSchema>;

export const ProjectSettingsSchema = z.object({
  /** Unit shown in the UI; storage is always mm. */
  unit: UnitSchema,
  dpi: z.number().int().min(36).max(1200),
  /** Trim size of every page. */
  width: positiveLength,
  height: positiveLength,
  bleed: nonNegLength,
  /** Permanent padding around the live area, the same on every page. */
  padding: PaddingSchema,
  defaultGutter: nonNegLength,
  readingDirection: ReadingDirectionSchema,
  /**
   * The first page sits alone (a cover, or a right-hand first page in
   * left-to-right books); the next pages pair up as spreads 2–3, 4–5…
   * When false, pages pair up from the start: 1–2, 3–4…
   */
  firstPageAlone: z.boolean(),
  /** Id of the size preset the settings came from, if unchanged. */
  presetId: z.string().optional(),
});
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

// ─── Styling primitives ────────────────────────────────────────────────────

export const StrokeSchema = z.object({
  color: ColorSchema,
  width: nonNegLength,
  /** Dash pattern in mm; empty for a solid line. */
  dash: z.array(nonNegLength),
});
export type Stroke = z.infer<typeof StrokeSchema>;

export const BlendModeSchema = z.enum([
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'luminosity',
]);
export type BlendMode = z.infer<typeof BlendModeSchema>;

export const AdjustmentTypeSchema = z.enum([
  'brightness',
  'contrast',
  'exposure',
  'saturation',
  'vibrance',
  'hue',
  'temperature',
  'colorize',
  'grayscale',
  'invert',
  'threshold',
  'posterize',
  'blur',
  'sharpen',
  'levels',
  'colorToTransparent',
  'selectiveColor',
  'halftone',
]);
export type AdjustmentType = z.infer<typeof AdjustmentTypeSchema>;

const AdjustmentScalarSchema = z.union([z.number(), z.string(), z.boolean(), z.array(z.number())]);

export const AdjustmentSchema = z.object({
  id: AdjustmentIdSchema,
  type: AdjustmentTypeSchema,
  enabled: z.boolean(),
  /** Values, or lists of records for repeated groups (such as color keys). */
  params: z.record(
    z.string(),
    z.union([AdjustmentScalarSchema, z.array(z.record(z.string(), AdjustmentScalarSchema))]),
  ),
});
export type Adjustment = z.infer<typeof AdjustmentSchema>;

export const GradientStopSchema = z.object({ offset: unitInterval, color: ColorSchema });
export type GradientStop = z.infer<typeof GradientStopSchema>;

/** 2 to 8 stops, kept in offset order. */
const stopList = <T extends z.ZodType<{ offset: number }>>(stop: T) =>
  z
    .array(stop)
    .min(2)
    .max(8)
    .overwrite((stops) =>
      stops.every((s, i) => i === 0 || stops[i - 1]!.offset <= s.offset)
        ? stops
        : [...stops].sort((a, b) => a.offset - b.offset),
    );

/** A linear or radial gradient, relative to the box it fills. */
const gradientShape = {
  kind: z.enum(['linear', 'radial']),
  /** 2 to 8 colors (alpha allowed) at offsets 0..1; kept in offset order. */
  stops: stopList(GradientStopSchema),
  /** Linear: direction in degrees (0 = left to right, clockwise); the gradient spans the box. */
  angle: z.number().finite(),
  /** Radial: the center as a fraction of the box (it may lie outside). */
  center: z.object({ x: z.number().min(-2).max(3), y: z.number().min(-2).max(3) }),
  /** Radial: 1 reaches the corners of the box from its middle. */
  radius: z.number().min(0.01).max(4),
};
export const GradientSchema = z.object(gradientShape);
export type Gradient = z.infer<typeof GradientSchema>;

/** A gradient saved in the project by name, to reuse as a preset. */
export const SavedGradientSchema = z.object({
  id: GradientIdSchema,
  name: z.string().trim().min(1).max(80),
  gradient: GradientSchema,
});
export type SavedGradient = z.infer<typeof SavedGradientSchema>;

export const FadeStopSchema = z.object({ offset: unitInterval, alpha: unitInterval });
export type FadeStop = z.infer<typeof FadeStopSchema>;

/** A transparency gradient over the frame an image fills: alpha 1 shows it, 0 hides it. */
export const ImageFadeSchema = z.object({ ...gradientShape, stops: stopList(FadeStopSchema) });
export type ImageFade = z.infer<typeof ImageFadeSchema>;

/**
 * An image placed inside a frame (panel, frame shape, background) or as a free image.
 * offsetX/offsetY are fractions of the frame's bounding box measured from its center;
 * scale is relative to the "cover" scale, so 1 means the image just fills the frame.
 */
export const ImageFillSchema = z.object({
  assetId: AssetIdSchema,
  offsetX: z.number().finite(),
  offsetY: z.number().finite(),
  scale: z.number().finite().positive(),
  rotation: z.number().finite(),
  flipX: z.boolean(),
  flipY: z.boolean(),
  opacity: unitInterval,
  blendMode: BlendModeSchema,
  adjustments: z.array(AdjustmentSchema),
  /** Fades the image along a gradient, on top of its opacity. */
  fade: ImageFadeSchema.optional(),
});
export type ImageFill = z.infer<typeof ImageFillSchema>;

/** Something that shows an image: a panel, a shape (frame), a floating image or the page background. */
export const ImageTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('panel'), id: PanelIdSchema }),
  z.object({ kind: z.literal('shape'), id: ElementIdSchema }),
  z.object({ kind: z.literal('image'), id: ElementIdSchema }),
  z.object({ kind: z.literal('background') }),
]);
export type ImageTarget = z.infer<typeof ImageTargetSchema>;

export const TonePatternSchema = z.enum(['dots', 'lines', 'noise']);
export type TonePattern = z.infer<typeof TonePatternSchema>;

/** A screentone: a halftone screen of dots, lines or noise at a given ruling and ink coverage. */
export const ToneSchema = z.object({
  pattern: TonePatternSchema,
  /** Screen ruling in lines per inch. */
  lpi: z.number().min(5).max(150),
  /** Screen angle in degrees. */
  angle: z.number().finite(),
  /** Ink coverage, 0..1. */
  value: unitInterval,
  color: ColorSchema,
  /** Paper color behind the screen, or null to let what is below show through. */
  background: ColorSchema.nullable(),
});
export type Tone = z.infer<typeof ToneSchema>;

export const GradientFillSchema = z.object({ type: z.literal('gradient'), ...gradientShape });
export type GradientFill = z.infer<typeof GradientFillSchema>;

export const FillSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('color'), color: ColorSchema }),
  GradientFillSchema,
  z.object({ type: z.literal('image'), image: ImageFillSchema }),
  z.object({ type: z.literal('tone'), tone: ToneSchema }),
]);
export type Fill = z.infer<typeof FillSchema>;

// ─── Panel layout graph ────────────────────────────────────────────────────

export const BorderSideSchema = z.enum(['top', 'right', 'bottom', 'left']);
export type BorderSide = z.infer<typeof BorderSideSchema>;

/**
 * How a node is held in place. Free nodes are corners where lines meet; border
 * nodes slide along the live-area border; edge nodes sit on another edge at
 * parameter t (a T-junction) and move with it.
 */
export const NodeConstraintSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('free') }),
  z.object({ type: z.literal('border'), side: BorderSideSchema, t: unitInterval }),
  z.object({ type: z.literal('edge'), edgeId: EdgeIdSchema, t: unitInterval }),
]);
export type NodeConstraint = z.infer<typeof NodeConstraintSchema>;

export const LayoutNodeSchema = z.object({
  id: NodeIdSchema,
  x: length,
  y: length,
  constraint: NodeConstraintSchema,
  locked: z.boolean(),
});
export type LayoutNode = z.infer<typeof LayoutNodeSchema>;

export const LayoutEdgeSchema = z.object({
  id: EdgeIdSchema,
  a: NodeIdSchema,
  b: NodeIdSchema,
  /** Overrides the layout gutter for this divider. */
  gutter: nonNegLength.optional(),
});
export type LayoutEdge = z.infer<typeof LayoutEdgeSchema>;

export const PanelSideExtentSchema = z.enum(['live', 'trim', 'bleed']);
export type PanelSideExtent = z.infer<typeof PanelSideExtentSchema>;

/** Hand-made looks for a panel border on top of its stroke. */
export const BorderEffectSchema = z.object({
  /** Inked jitter: 0 is a clean ruled line, 1 is very loose. */
  rough: z.number().min(0).max(1),
  /** Draws a second, thinner line inside the border. */
  double: z.boolean(),
});
export type BorderEffect = z.infer<typeof BorderEffectSchema>;

export const ShadowSchema = z.object({
  color: ColorSchema,
  opacity: unitInterval,
  /** Blur radius in mm. */
  blur: nonNegLength,
  offsetX: length,
  offsetY: length,
});
export type Shadow = z.infer<typeof ShadowSchema>;

export const PanelSchema = z.object({
  id: PanelIdSchema,
  /** A point inside the panel, used to keep its identity when the layout changes. */
  seed: PointSchema,
  fill: FillSchema,
  border: StrokeSchema,
  borderEffect: BorderEffectSchema,
  cornerRadius: nonNegLength,
  /** A drop shadow cast outside the panel, or null. */
  shadow: ShadowSchema.nullable(),
  /** How far each outer side extends: to the live area, the trim or the bleed. */
  extent: z.object({
    top: PanelSideExtentSchema,
    right: PanelSideExtentSchema,
    bottom: PanelSideExtentSchema,
    left: PanelSideExtentSchema,
  }),
  notes: z.string(),
});
export type Panel = z.infer<typeof PanelSchema>;

export const LayoutGraphSchema = z.object({
  gutter: nonNegLength,
  nodes: z.array(LayoutNodeSchema),
  edges: z.array(LayoutEdgeSchema),
  panels: z.array(PanelSchema),
});
export type LayoutGraph = z.infer<typeof LayoutGraphSchema>;

// ─── Elements ──────────────────────────────────────────────────────────────

export const ZLayerSchema = z.enum(['below', 'above']);

const elementBase = {
  id: ElementIdSchema,
  name: z.string(),
  /** Top-left of the unrotated box, in page mm. */
  x: length,
  y: length,
  width: nonNegLength,
  height: nonNegLength,
  /** Degrees, clockwise, around the box center. */
  rotation: z.number().finite(),
  opacity: unitInterval,
  visible: z.boolean(),
  locked: z.boolean(),
  /** Whether the element is drawn below or above the panel layer. */
  zLayer: ZLayerSchema,
};

export const ShapeKindSchema = z.enum(['rect', 'ellipse', 'polygon', 'star', 'path']);
export type ShapeKind = z.infer<typeof ShapeKindSchema>;
export type ZLayer = z.infer<typeof ZLayerSchema>;

export const BezierHandlesSchema = z.object({
  /** Incoming handle (toward the previous point), or null for a sharp corner. */
  in: PointSchema.nullable(),
  /** Outgoing handle (toward the next point), or null. */
  out: PointSchema.nullable(),
});
export type BezierHandles = z.infer<typeof BezierHandlesSchema>;

export const BurstSchema = z.object({
  /** Number of spikes. */
  points: z.number().int().min(3).max(64),
  /** Inner radius as a share of the outer radius. */
  innerRadius: z.number().min(0.05).max(1),
  /** Random variation of spike length and angle: 0 is a regular star. */
  jitter: z.number().min(0).max(1),
});
export type Burst = z.infer<typeof BurstSchema>;

export const ShapeElementSchema = z.object({
  ...elementBase,
  type: z.literal('shape'),
  shape: ShapeKindSchema,
  /** Polygon/path points normalized to the element box (0..1). */
  points: z.array(PointSchema),
  fill: FillSchema,
  stroke: StrokeSchema,
  cornerRadius: nonNegLength,
  /** When true the shape is an image frame that behaves like a panel. */
  actsAsPanel: z.boolean(),
  /** Bézier handles for `path` shapes, one per point (normalized like the points); empty otherwise. */
  curves: z.array(BezierHandlesSchema),
  /** Whether a `path` closes back to its first point. Other shapes are always closed. */
  closed: z.boolean(),
  /** Star/burst parameters; when set, the outline is generated from them. */
  burst: BurstSchema.optional(),
  blendMode: BlendModeSchema,
  shadow: ShadowSchema.nullable(),
  /**
   * Draws a gutter-wide, page-colored outline around the shape so it looks cut
   * into the panels below it.
   */
  knockout: z.boolean(),
});
export type ShapeElement = z.infer<typeof ShapeElementSchema>;

/**
 * A simple polygon mask for floating images, as used by panel break-outs: the
 * image stays visible inside `keep` (usually the panel outline) and on one
 * side of a horizontal line, and is erased everywhere else. Coordinates are
 * normalized to the element box (0..1), so the mask moves with the image.
 */
export const ImageMaskSchema = z.object({
  keep: z.array(PointSchema).min(3),
  /** Normalized y of the break-out line. */
  line: z.number().finite(),
  /** Which side of the line stays visible outside `keep`. */
  side: z.enum(['above', 'below']),
});
export type ImageMask = z.infer<typeof ImageMaskSchema>;

export const ImageElementSchema = z.object({
  ...elementBase,
  type: z.literal('image'),
  /** The image is stretched to the box; offset, scale and rotation then apply inside it. */
  image: ImageFillSchema,
  /** Resizing keeps the box's proportions. */
  lockAspect: z.boolean(),
  mask: ImageMaskSchema.nullable(),
});
export type ImageElement = z.infer<typeof ImageElementSchema>;

export const TextStyleSchema = z.object({
  fontFamily: z.string().min(1),
  /** Points. */
  fontSize: z.number().positive(),
  fontWeight: z.number().int().min(100).max(900),
  italic: z.boolean(),
  allCaps: z.boolean(),
  color: ColorSchema,
  align: z.enum(['left', 'center', 'right', 'justify']),
  verticalAlign: z.enum(['top', 'middle', 'bottom']),
  lineHeight: z.number().positive(),
  /** Extra space between letters, as a share of the font size (0.1 = 10 %). */
  letterSpacing: z.number().min(-0.5).max(2),
  /** Vertical stacks letters top to bottom in columns read right to left (manga). */
  orientation: z.enum(['horizontal', 'vertical']),
  /** Drawn outside the letters (mm). */
  outline: z.object({ color: ColorSchema, width: nonNegLength }),
  shadow: ShadowSchema.nullable(),
});
export type TextStyle = z.infer<typeof TextStyleSchema>;

/**
 * How a text box relates to its text: `autoWidth` sizes the box to the text
 * (no wrapping), `growBox` keeps the width and grows the height, `shrinkText`
 * scales the text down to fit the box, `none` leaves both alone.
 */
export const AutoFitSchema = z.enum(['none', 'shrinkText', 'growBox', 'autoWidth']);
export type AutoFit = z.infer<typeof AutoFitSchema>;

/** A named, project-level text style; linked text follows its changes. */
export const TextStyleDefSchema = z.object({
  id: TextStyleIdSchema,
  name: z.string().trim().min(1).max(80),
  style: TextStyleSchema,
});
export type TextStyleDef = z.infer<typeof TextStyleDefSchema>;

export const ContainmentSchema = z.enum(['float', 'contain', 'clip']);
export type Containment = z.infer<typeof ContainmentSchema>;

export const TextElementSchema = z.object({
  ...elementBase,
  type: z.literal('text'),
  text: z.string(),
  style: TextStyleSchema,
  /** Background of the text box, behind the letters. */
  fill: FillSchema,
  autoFit: AutoFitSchema,
  /** The project text style this text follows, if linked. */
  styleId: TextStyleIdSchema.optional(),
  /** Float above everything, stay inside the panel it sits on, or be cut by its edges. */
  containment: ContainmentSchema,
  containerPanelId: PanelIdSchema.optional(),
});
export type TextElement = z.infer<typeof TextElementSchema>;

export const BalloonKindSchema = z.enum([
  'speech',
  'speechRect',
  'thought',
  'caption',
  'narration',
  'shout',
  'whisper',
  'electronic',
]);
export type BalloonKind = z.infer<typeof BalloonKindSchema>;

/** What a containment default applies to: a balloon kind, or plain text. */
export const ContainmentTargetSchema = z.enum([...BalloonKindSchema.options, 'text']);
export type ContainmentTarget = z.infer<typeof ContainmentTargetSchema>;

export const TailSchema = z.object({
  /** Tip position in page mm. */
  tip: PointSchema,
  baseWidth: nonNegLength,
  /** -1..1 curvature of the tail. */
  bend: z.number().min(-1).max(1),
});
export type Tail = z.infer<typeof TailSchema>;

/** How a balloon's outline is drawn: cloud bumps, burst spikes or electronic teeth. */
export const BalloonLookSchema = z.object({
  /** Number of bumps (thought), spikes (shout) or teeth (electronic). */
  points: z.number().int().min(3).max(64),
  /** How far bumps and spikes stick out, 0..1. */
  depth: unitInterval,
  /** Random variation, 0 = regular. Seeded by the balloon id, so it never changes. */
  jitter: unitInterval,
});
export type BalloonLook = z.infer<typeof BalloonLookSchema>;

/** A narrow bridge to another balloon on the page ("continued speech"). */
export const BalloonLinkSchema = z.object({
  to: ElementIdSchema,
  /** Bridge width, mm. */
  width: positiveLength,
});
export type BalloonLink = z.infer<typeof BalloonLinkSchema>;

/** The look of a balloon kind, saved as the project's default for that kind. */
export const BalloonStyleSchema = z.object({
  fill: FillSchema,
  stroke: StrokeSchema,
  padding: nonNegLength,
  look: BalloonLookSchema,
  shadow: ShadowSchema.nullable(),
  aspect: z.number().min(0.25).max(6),
  textStyleId: TextStyleIdSchema.optional(),
});
export type BalloonStyle = z.infer<typeof BalloonStyleSchema>;

export const BalloonElementSchema = z.object({
  ...elementBase,
  type: z.literal('balloon'),
  kind: BalloonKindSchema,
  text: z.string(),
  style: TextStyleSchema,
  fill: FillSchema,
  stroke: StrokeSchema,
  /** Space between the text and the outline, mm. */
  padding: nonNegLength,
  /** The body is sized around its text; a manual resize turns this off (the text then shrinks to fit). */
  autoSize: z.boolean(),
  /** Preferred width / height of the text block when auto-sizing. */
  aspect: z.number().min(0.25).max(6),
  look: BalloonLookSchema,
  shadow: ShadowSchema.nullable(),
  link: BalloonLinkSchema.nullable(),
  tails: z.array(TailSchema),
  containment: ContainmentSchema,
  containerPanelId: PanelIdSchema.optional(),
  /** Character speaking, used by script import and reading-order tools. */
  speaker: z.string().optional(),
  /** The project text style the balloon's text follows, if linked. */
  styleId: TextStyleIdSchema.optional(),
});
export type BalloonElement = z.infer<typeof BalloonElementSchema>;

// ─── SFX lettering ─────────────────────────────────────────────────────────

/** How SFX letters are bent: presets that reshape the whole word. */
export const SfxWarpKindSchema = z.enum(['none', 'arc', 'bulge', 'wave', 'rise', 'perspective', 'shake']);
export type SfxWarpKind = z.infer<typeof SfxWarpKindSchema>;

export const SfxWarpSchema = z.object({
  kind: SfxWarpKindSchema,
  /** Strength and direction, -1..1 (arc: negative sags, bulge: negative pinches). */
  amount: z.number().min(-1).max(1),
});
export type SfxWarp = z.infer<typeof SfxWarpSchema>;

export const SfxFillSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('color'), color: ColorSchema }),
  GradientFillSchema,
  /** An image tiled across the letters; `size` is the tile width in mm. */
  z.object({ type: z.literal('pattern'), assetId: AssetIdSchema, size: z.number().positive() }),
]);
export type SfxFill = z.infer<typeof SfxFillSchema>;

export const SfxOutlineSchema = z.object({ color: ColorSchema, width: nonNegLength });
export type SfxOutline = z.infer<typeof SfxOutlineSchema>;

/** A solid 3D-ish depth behind the letters. */
export const SfxExtrudeSchema = z.object({
  color: ColorSchema,
  /** mm. */
  depth: nonNegLength,
  /** Direction the depth goes, degrees (0 = right, clockwise). */
  angle: z.number().finite(),
});
export type SfxExtrude = z.infer<typeof SfxExtrudeSchema>;

/** Random per-letter rotation and size, repeatable through the seed. */
export const SfxJitterSchema = z.object({
  /** Largest rotation, degrees. */
  rotation: z.number().min(0).max(45),
  /** Largest size change, as a share (0.2 = ±20 %). */
  scale: z.number().min(0).max(0.6),
  seed: z.number().int(),
});
export type SfxJitter = z.infer<typeof SfxJitterSchema>;

/** A baseline the letters follow, normalized to the element box like path shapes. */
export const SfxPathSchema = z.object({
  points: z.array(PointSchema).min(2),
  curves: z.array(BezierHandlesSchema),
  /** Where the text starts along the path, as a share of its length. */
  start: unitInterval,
});
export type SfxPath = z.infer<typeof SfxPathSchema>;

export const SfxElementSchema = z.object({
  ...elementBase,
  type: z.literal('sfx'),
  text: z.string(),
  fontFamily: z.string().min(1),
  fontWeight: z.number().int().min(100).max(900),
  italic: z.boolean(),
  /** Extra space between letters, as a share of the letter height. */
  letterSpacing: z.number().min(-0.5).max(2),
  warp: SfxWarpSchema,
  /** Stretch the letters to fill the box; otherwise they keep their proportions. */
  stretch: z.boolean(),
  path: SfxPathSchema.nullable(),
  jitter: SfxJitterSchema,
  fill: SfxFillSchema,
  /** Up to three outlines, innermost first; widths add up outward. */
  outlines: z.array(SfxOutlineSchema).max(3),
  extrude: SfxExtrudeSchema.nullable(),
  shadow: ShadowSchema.nullable(),
});
export type SfxElement = z.infer<typeof SfxElementSchema>;

export const TextureKindSchema = z.enum(['paper', 'grain', 'canvas', 'newsprint']);
export type TextureKind = z.infer<typeof TextureKindSchema>;

const fxCount = z.number().int().min(1).max(600);
const fxSeed = z.number().int().nonnegative();

/** Procedural comic effects drawn inside the element box. */
export const FxEffectSchema = z.discriminatedUnion('kind', [
  /** Radial lines pointing at a center, with a clear area around it. */
  z.object({
    kind: z.literal('focus'),
    /** Center, normalized to the box. */
    center: PointSchema,
    count: fxCount,
    /** Line width at the outer end, mm. */
    thickness: z.number().positive().max(50),
    variation: unitInterval,
    /** Clear area around the center, as a share of the box half-size. */
    innerRadius: z.number().min(0).max(2),
    seed: fxSeed,
  }),
  /** Parallel lines along a direction of motion. */
  z.object({
    kind: z.literal('speed'),
    /** Direction of motion in degrees (0 = right, clockwise). */
    angle: z.number().finite(),
    count: fxCount,
    thickness: z.number().positive().max(50),
    variation: unitInterval,
    /** 0: even strips; 1: lines narrow to a point at their start. */
    taper: unitInterval,
    /** Share of the box each line spans, 0..1. */
    length: z.number().min(0.05).max(1),
    seed: fxSeed,
  }),
  /** A seamless procedural texture, usually multiplied over the page. */
  z.object({
    kind: z.literal('texture'),
    texture: TextureKindSchema,
    /** Size of one texture tile, mm. */
    scale: z.number().min(5).max(500),
    seed: fxSeed,
  }),
]);
export type FxEffect = z.infer<typeof FxEffectSchema>;
export type FxKind = FxEffect['kind'];

export const FxElementSchema = z.object({
  ...elementBase,
  type: z.literal('fx'),
  effect: FxEffectSchema,
  /** Line color (textures are gray and ignore it). */
  color: ColorSchema,
  blendMode: BlendModeSchema,
  /** The panel the effect is clipped to, or null to draw over its whole box. */
  clipPanelId: PanelIdSchema.nullable(),
});
export type FxElement = z.infer<typeof FxElementSchema>;

type ElementBase = z.infer<z.ZodObject<typeof elementBase>>;

export interface GroupElement extends ElementBase {
  type: 'group';
  children: Element[];
}

export type Element =
  ShapeElement | ImageElement | TextElement | BalloonElement | SfxElement | FxElement | GroupElement;
export type ElementType = Element['type'];

export const ElementSchema: z.ZodType<Element> = z.lazy(() =>
  z.discriminatedUnion('type', [
    ShapeElementSchema,
    ImageElementSchema,
    TextElementSchema,
    BalloonElementSchema,
    SfxElementSchema,
    FxElementSchema,
    GroupElementSchema,
  ]),
);

export const GroupElementSchema = z.object({
  ...elementBase,
  type: z.literal('group'),
  get children(): z.ZodArray<z.ZodType<Element>> {
    return z.array(ElementSchema);
  },
});

// ─── Pages, chapters, project ──────────────────────────────────────────────

export const PageStatusSchema = z.enum(['idea', 'draft', 'inked', 'lettered', 'done']);
export type PageStatus = z.infer<typeof PageStatusSchema>;

export const PageTagsSchema = z.object({
  characters: z.array(z.string()),
  locations: z.array(z.string()),
  events: z.array(z.string()),
});
export type PageTags = z.infer<typeof PageTagsSchema>;

/** Guide positions in mm from the trim's top-left corner. */
export const GuidesSchema = z.object({
  vertical: z.array(length),
  horizontal: z.array(length),
});
export type Guides = z.infer<typeof GuidesSchema>;

/**
 * A hand-made reading order. Empty lists mean automatic (rows in the reading
 * direction); panels and lettering missing from a list follow in automatic order.
 */
export const ReadingOrderSchema = z.object({
  panels: z.array(PanelIdSchema),
  /** Balloons and text, across the whole page. */
  lettering: z.array(ElementIdSchema),
});
export type ReadingOrder = z.infer<typeof ReadingOrderSchema>;

export const PageSchema = z.object({
  id: PageIdSchema,
  title: z.string(),
  notes: z.string(),
  tags: PageTagsSchema,
  status: PageStatusSchema,
  background: FillSchema,
  layout: LayoutGraphSchema,
  elements: z.array(ElementSchema),
  guides: GuidesSchema,
  readingOrder: ReadingOrderSchema,
});
export type Page = z.infer<typeof PageSchema>;

/** Word counts above these show a warning (lettering that crowds the art). */
export const WordLimitsSchema = z.object({
  balloon: z.number().int().min(1).max(10000),
  page: z.number().int().min(1).max(100000),
});
export type WordLimits = z.infer<typeof WordLimitsSchema>;

/** Image files (one per page), or one document: a print PDF or a CBZ comic archive. */
export const ExportFormatSchema = z.enum(['png', 'jpeg', 'webp', 'pdf', 'cbz']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;
/** How pages are stored inside a PDF or CBZ. */
export const PageImageFormatSchema = z.enum(['jpeg', 'png']);
export type PageImageFormat = z.infer<typeof PageImageFormatSchema>;

/** How pages are exported as image files. */
export const ExportSettingsSchema = z.object({
  format: ExportFormatSchema,
  /** JPEG and WebP quality, 0.1–1. */
  quality: z.number().min(0.1).max(1),
  dpi: z.number().int().min(36).max(2400),
  includeBleed: z.boolean(),
  /** Leave out the page color (PNG and WebP). */
  transparent: z.boolean(),
  /** File name with tokens such as {project} and {pageNo}; the extension is added. */
  nameTemplate: z.string().trim().min(1).max(200),
  /** Pad numbers with zeros so files sort in order (001, 002…). */
  zeroPad: z.boolean(),
  /** One folder per chapter (image files, and chapter folders inside a CBZ). */
  chapterFolders: z.boolean(),
  /** PDF and CBZ: how each page is stored. */
  pageImage: PageImageFormatSchema,
  /** PDF: crop marks around the trim. */
  cropMarks: z.boolean(),
  /** PDF: facing pages side by side (the first page alone, as the cover). */
  spreads: z.boolean(),
  /** PDF and CBZ metadata. */
  author: z.string().max(200),
  /** PDF and CBZ: the file name, with tokens such as {project} and {date}. */
  documentName: z.string().trim().min(1).max(200),
});
export type ExportSettings = z.infer<typeof ExportSettingsSchema>;

export const ExportPresetSchema = z.object({
  id: ExportPresetIdSchema,
  name: z.string().trim().min(1).max(80),
  settings: ExportSettingsSchema,
});
export type ExportPreset = z.infer<typeof ExportPresetSchema>;

export const ChapterSchema = z.object({
  id: ChapterIdSchema,
  title: z.string(),
  color: ColorSchema,
  collapsed: z.boolean(),
  synopsis: z.string(),
  pageIds: z.array(PageIdSchema),
});
export type Chapter = z.infer<typeof ChapterSchema>;

export const AssetRefSchema = z.object({
  id: AssetIdSchema,
  /** SHA-256 of the bytes; the blob is stored once per hash. */
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string(),
  mime: z.string(),
  bytes: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  hasAlpha: z.boolean(),
  createdAt: TimestampSchema,
});
export type AssetRef = z.infer<typeof AssetRefSchema>;

export const FontRefSchema = z.object({
  id: FontIdSchema,
  family: z.string().min(1),
  source: z.enum(['bundled', 'user']),
  /** Unused; fonts are stored by hash. Kept so older files still load. */
  assetId: AssetIdSchema.optional(),
  /** For user fonts: SHA-256 of the font file in the asset store. */
  hash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  fileName: z.string().optional(),
  mime: z.string().optional(),
  bytes: z.number().int().nonnegative().optional(),
  /** The face's weight (100–900) and style; one FontRef per file. */
  weight: z.number().int().min(100).max(900).optional(),
  italic: z.boolean().optional(),
});
export type FontRef = z.infer<typeof FontRefSchema>;

/** Layout templates use live-area-normalized coordinates (0..1) so they fit any page size. */
export const LayoutTemplateSchema = z.object({
  id: TemplateIdSchema,
  name: z.string().min(1),
  category: z.enum(['grid', 'action', 'manga', 'splash', 'mine']),
  layout: LayoutGraphSchema,
});
export type LayoutTemplate = z.infer<typeof LayoutTemplateSchema>;

export const ProjectSchema = z.object({
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id: ProjectIdSchema,
  name: z.string().min(1),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  settings: ProjectSettingsSchema,
  /** Reading order: chapters in order, each listing its pages in order. */
  chapters: z.array(ChapterSchema).min(1),
  pages: z.record(PageIdSchema, PageSchema),
  assets: z.record(AssetIdSchema, AssetRefSchema),
  fonts: z.array(FontRefSchema),
  /** Named text styles ("Dialogue", "Caption", "SFX"). */
  textStyles: z.array(TextStyleDefSchema),
  /** Gradients saved by name, offered next to the built-in presets. */
  gradients: z.array(SavedGradientSchema),
  /** Default look of new balloons, per kind. */
  balloonStyles: z.partialRecord(BalloonKindSchema, BalloonStyleSchema),
  /** How new balloons of each kind (and new text, as "text") are placed in panels. */
  containmentDefaults: z.partialRecord(ContainmentTargetSchema, ContainmentSchema),
  wordLimits: WordLimitsSchema,
  /** Export settings saved by name ("Web preview", "Print 300 DPI"). */
  exportPresets: z.array(ExportPresetSchema),
  templates: z.array(LayoutTemplateSchema),
  /** Guides shown on every page, in addition to each page's own guides. */
  guides: GuidesSchema,
});
export type Project = z.infer<typeof ProjectSchema>;
