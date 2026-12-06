import { z } from 'zod';

export const PointSchema = z.object({ x: z.number(), y: z.number() });
export type Point = z.infer<typeof PointSchema>;

export const RectSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});
export type Rect = z.infer<typeof RectSchema>;

/** CSS-style hex color: #rgb, #rrggbb or #rrggbbaa. */
export const ColorSchema = z
  .string()
  .regex(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i, 'Expected a hex color');
export type Color = z.infer<typeof ColorSchema>;

/** ISO-8601 timestamp. */
export const TimestampSchema = z.iso.datetime();
