import type { AdjustmentId } from '@core/model';

/**
 * What the next click on the image editor's preview does:
 * - `add`: picks the color of a new key,
 * - `color`: picks a new color for key `index`,
 * - `seed`: adds a flood-fill seed to (contiguous) key `index`,
 * - `param`: picks the value of a color parameter (such as a target color).
 */
export type Picking =
  | { adjustmentId: AdjustmentId; action: 'add' }
  | { adjustmentId: AdjustmentId; action: 'color' | 'seed'; index: number }
  | { adjustmentId: AdjustmentId; action: 'param'; key: string };
