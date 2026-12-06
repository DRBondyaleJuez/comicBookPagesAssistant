import { newId } from '../model/ids';
import type { Adjustment, AdjustmentType } from '../model';

/** One editable parameter of an adjustment. */
export type ParamSpec =
  | {
      kind: 'number';
      key: string;
      label: string;
      min: number;
      max: number;
      step: number;
      default: number;
      unit?: string;
    }
  | {
      kind: 'choice';
      key: string;
      label: string;
      options: { value: string; label: string }[];
      default: string;
    }
  | { kind: 'color'; key: string; label: string; default: string }
  | { kind: 'boolean'; key: string; label: string; default: boolean };

export type AdjustmentCategory = 'light' | 'color' | 'tone' | 'detail' | 'transparency';

export interface AdjustmentDef {
  type: AdjustmentType;
  label: string;
  category: AdjustmentCategory;
  params: ParamSpec[];
  /** Spatial adjustments read neighbouring pixels (blur, sharpen). */
  spatial?: boolean;
}

export type ParamValue = Adjustment['params'][string];
export type Params = Record<string, ParamValue>;

const num = (
  key: string,
  label: string,
  min: number,
  max: number,
  def: number,
  step = 1,
  unit?: string,
): ParamSpec => ({ kind: 'number', key, label, min, max, step, default: def, unit });

/** The adjustments built by the pipeline in 5.1, in menu order. */
export const ADJUSTMENT_DEFS: Partial<Record<AdjustmentType, AdjustmentDef>> = {
  brightness: {
    type: 'brightness',
    label: 'Brightness',
    category: 'light',
    params: [num('amount', 'Amount', -100, 100, 0)],
  },
  contrast: {
    type: 'contrast',
    label: 'Contrast',
    category: 'light',
    params: [num('amount', 'Amount', -100, 100, 0)],
  },
  exposure: {
    type: 'exposure',
    label: 'Exposure',
    category: 'light',
    params: [num('ev', 'Exposure', -4, 4, 0, 0.05, 'EV')],
  },
  levels: {
    type: 'levels',
    label: 'Levels',
    category: 'light',
    params: [
      num('black', 'Black point', 0, 254, 0),
      num('white', 'White point', 1, 255, 255),
      num('gamma', 'Gamma', 0.1, 9.99, 1, 0.01),
    ],
  },
  saturation: {
    type: 'saturation',
    label: 'Saturation',
    category: 'color',
    params: [num('amount', 'Amount', -100, 100, 0)],
  },
  vibrance: {
    type: 'vibrance',
    label: 'Vibrance',
    category: 'color',
    params: [num('amount', 'Amount', -100, 100, 0)],
  },
  hue: {
    type: 'hue',
    label: 'Hue shift',
    category: 'color',
    params: [num('shift', 'Shift', -180, 180, 0, 1, '°')],
  },
  temperature: {
    type: 'temperature',
    label: 'Temperature',
    category: 'color',
    params: [num('temperature', 'Temperature', -100, 100, 0), num('tint', 'Tint', -100, 100, 0)],
  },
  colorize: {
    type: 'colorize',
    label: 'Colorize',
    category: 'color',
    params: [
      num('hue', 'Hue', 0, 360, 30, 1, '°'),
      num('saturation', 'Saturation', 0, 100, 50),
      num('strength', 'Strength', 0, 100, 100),
    ],
  },
  grayscale: {
    type: 'grayscale',
    label: 'Black & white',
    category: 'color',
    params: [
      num('red', 'Reds', -200, 300, 21, 1, '%'),
      num('green', 'Greens', -200, 300, 72, 1, '%'),
      num('blue', 'Blues', -200, 300, 7, 1, '%'),
    ],
  },
  invert: { type: 'invert', label: 'Invert', category: 'tone', params: [] },
  threshold: {
    type: 'threshold',
    label: 'Threshold',
    category: 'tone',
    params: [num('level', 'Level', 0, 255, 128), num('smooth', 'Smoothness', 0, 100, 0)],
  },
  posterize: {
    type: 'posterize',
    label: 'Posterize',
    category: 'tone',
    params: [num('levels', 'Levels', 2, 32, 4)],
  },
  blur: {
    type: 'blur',
    label: 'Gaussian blur',
    category: 'detail',
    spatial: true,
    params: [num('radius', 'Radius', 0, 100, 4, 0.1, 'px')],
  },
  sharpen: {
    type: 'sharpen',
    label: 'Unsharp mask',
    category: 'detail',
    spatial: true,
    params: [
      num('amount', 'Amount', 0, 500, 100, 1, '%'),
      num('radius', 'Radius', 0.1, 50, 1.5, 0.1, 'px'),
      num('threshold', 'Threshold', 0, 255, 0),
    ],
  },
};

export function adjustmentDef(type: AdjustmentType): AdjustmentDef | undefined {
  return ADJUSTMENT_DEFS[type];
}

/** A new adjustment with default parameters (overridden by `params`). */
export function createAdjustment(type: AdjustmentType, params: Params = {}): Adjustment {
  const def = ADJUSTMENT_DEFS[type];
  const defaults: Params = {};
  for (const spec of def?.params ?? []) defaults[spec.key] = spec.default;
  return { id: newId('adjustment'), type, enabled: true, params: { ...defaults, ...params } };
}

/** A number parameter, falling back to its default and clamped to its range. */
export function numParam(adj: Adjustment, key: string): number {
  const spec = ADJUSTMENT_DEFS[adj.type]?.params.find((p) => p.key === key);
  const fallback = spec?.kind === 'number' ? spec.default : 0;
  const v = adj.params[key];
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return spec?.kind === 'number' ? Math.min(spec.max, Math.max(spec.min, n)) : n;
}

/** Why an adjustment's parameters are invalid, or null if they are fine. */
export function adjustmentIssue(adj: Adjustment): string | null {
  const def = ADJUSTMENT_DEFS[adj.type];
  if (!def) return null;
  for (const spec of def.params) {
    const v = adj.params[spec.key];
    if (v === undefined) continue;
    if (spec.kind === 'number') {
      if (typeof v !== 'number' || v < spec.min || v > spec.max) {
        return `${def.label}: ${spec.label} must be a number from ${spec.min} to ${spec.max}`;
      }
    } else if (spec.kind === 'choice') {
      if (!spec.options.some((o) => o.value === v))
        return `${def.label}: unknown ${spec.label} "${String(v)}"`;
    } else if (spec.kind === 'color') {
      if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v))
        return `${def.label}: ${spec.label} must be #rrggbb`;
    } else if (typeof v !== 'boolean') {
      return `${def.label}: ${spec.label} must be true or false`;
    }
  }
  return null;
}

/** Whether an adjustment changes anything at its current settings. */
export function isNoop(adj: Adjustment): boolean {
  const p = (k: string) => numParam(adj, k);
  switch (adj.type) {
    case 'brightness':
    case 'contrast':
    case 'saturation':
    case 'vibrance':
      return p('amount') === 0;
    case 'exposure':
      return p('ev') === 0;
    case 'hue':
      return p('shift') === 0;
    case 'temperature':
      return p('temperature') === 0 && p('tint') === 0;
    case 'colorize':
      return p('strength') === 0;
    case 'levels':
      return p('black') === 0 && p('white') === 255 && p('gamma') === 1;
    case 'blur':
      return p('radius') === 0;
    case 'sharpen':
      return p('amount') === 0;
    default:
      return false;
  }
}

/** The adjustments that do something, in order. */
export function activeAdjustments(list: readonly Adjustment[]): Adjustment[] {
  return list.filter((a) => a.enabled && !!ADJUSTMENT_DEFS[a.type] && !isNoop(a));
}

/** A stable key for what a stack does (ids, disabled and no-op steps don't count). */
export function adjustmentsKey(list: readonly Adjustment[]): string {
  return activeAdjustments(list)
    .map((a) => {
      const keys = Object.keys(a.params).sort();
      return `${a.type}(${keys.map((k) => `${k}=${JSON.stringify(a.params[k])}`).join(',')})`;
    })
    .join('|');
}
