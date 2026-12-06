import { z } from 'zod';
import { newId } from '../model/ids';
import { AdjustmentSchema, type Adjustment } from '../model';
import {
  adjustmentIssue,
  createAdjustment,
  SELECTIVE_COLOR_PRESETS,
  type AdjustmentCategory,
} from './adjustments';

/** A saved adjustment stack (built in, or saved by the user in global settings). */
export const StackPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  adjustments: z.array(AdjustmentSchema),
});
export type StackPreset = z.infer<typeof StackPresetSchema> & { builtIn?: boolean };

export const CATEGORY_LABELS: Record<AdjustmentCategory, string> = {
  light: 'Light',
  color: 'Color',
  tone: 'Tone',
  detail: 'Detail',
  transparency: 'Transparency',
};

/** A copy of a stack with fresh ids (for pasting or applying a preset). */
export function cloneAdjustments(list: readonly Adjustment[]): Adjustment[] {
  return list.map((a) => ({ ...structuredClone(a), id: newId('adjustment') }));
}

/** Moves the item at `from` to index `to` (both within the list). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [item] = out.splice(from, 1);
  if (item === undefined) return out;
  out.splice(Math.max(0, Math.min(out.length, to)), 0, item);
  return out;
}

const stack = (
  id: string,
  name: string,
  steps: [Adjustment['type'], Record<string, unknown>][],
): StackPreset => ({
  id: `builtin:${id}`,
  name,
  builtIn: true,
  adjustments: steps.map(([type, params]) => createAdjustment(type, params as never)),
});

/** Looks that ship with the app. */
export const BUILT_IN_PRESETS: StackPreset[] = [
  stack('sepia', 'Sepia', [
    ['grayscale', {}],
    ['colorize', { hue: 32, saturation: 45, strength: 80 }],
    ['contrast', { amount: 10 }],
  ]),
  stack('noir', 'Noir', [
    ['grayscale', {}],
    ['contrast', { amount: 45 }],
    ['levels', { black: 20, white: 235, gamma: 0.9 }],
  ]),
  stack('vintage', 'Vintage fade', [
    ['saturation', { amount: -35 }],
    ['temperature', { temperature: 30, tint: 10 }],
    ['levels', { black: 0, white: 230, gamma: 1.1 }],
    ['contrast', { amount: -20 }],
  ]),
  stack('punchy', 'Punchy', [
    ['contrast', { amount: 25 }],
    ['vibrance', { amount: 45 }],
    ['sharpen', { amount: 80, radius: 1.2 }],
  ]),
  stack('night', 'Day for night', [
    ['exposure', { ev: -1.2 }],
    ['temperature', { temperature: -70, tint: 0 }],
    ['saturation', { amount: -40 }],
  ]),
  stack('ink', 'Comic ink', [
    ['sharpen', { amount: 120, radius: 1.5 }],
    ['threshold', { level: 120, smooth: 15 }],
  ]),
  stack('halftone', 'Pop poster', [
    ['saturation', { amount: 60 }],
    ['posterize', { levels: 5 }],
  ]),
  ...SELECTIVE_COLOR_PRESETS.map((p) => stack(p.id, p.label, [[p.type, p.params]])),
];

/** Checks a preset's steps; returns the problem or null. */
export function presetIssue(preset: StackPreset): string | null {
  for (const a of preset.adjustments) {
    const issue = adjustmentIssue(a);
    if (issue) return issue;
  }
  return null;
}
