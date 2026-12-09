import { newId } from '../model/ids';
import type { Adjustment, AdjustmentType } from '../model';

/** Shows a parameter only while another (choice) parameter has one of these values. */
export interface ParamCondition {
  key: string;
  values: string[];
}

/** One editable parameter of an adjustment. */
export type ParamSpec = (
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
  | { kind: 'boolean'; key: string; label: string; default: boolean }
  /** Up to `max` color keys (color to transparent). */
  | { kind: 'keys'; key: string; label: string; max: number; default: [] }
) & { when?: ParamCondition };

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

/** Most color keys one "Color to transparent" step can hold. */
export const MAX_KEYS = 4;

/** One key of "Color to transparent". */
export interface ColorKey {
  /** #rrggbb */
  color: string;
  /** How far (perceptually, in OKLab) a color may be from the key and still vanish: 0..100. */
  tolerance: number;
  /** Width of the soft edge beyond the tolerance: 0..100. */
  softness: number;
  /** Global keys every matching pixel; contiguous only the regions connected to the seeds. */
  mode: 'global' | 'contiguous';
  /** Seed points for contiguous mode, normalized to the image: x0, y0, x1, y1, … */
  seeds: number[];
}

export const DEFAULT_KEY: Omit<ColorKey, 'color'> = { tolerance: 12, softness: 8, mode: 'global', seeds: [] };

/** OKLab distance at tolerance 100 and the soft-edge width at softness 100. */
export const KEY_TOLERANCE_RANGE = 0.35;
export const KEY_SOFTNESS_RANGE = 0.25;

const HEX = /^#[0-9a-f]{6}$/i;

/** The valid keys of an adjustment, with defaults filled in. */
export function colorKeys(adj: Adjustment): ColorKey[] {
  const raw = adj.params.keys;
  if (!Array.isArray(raw)) return [];
  const out: ColorKey[] = [];
  for (const k of raw.slice(0, MAX_KEYS)) {
    if (typeof k !== 'object' || k === null || Array.isArray(k)) continue;
    const r = k as Record<string, unknown>;
    if (typeof r.color !== 'string' || !HEX.test(r.color)) continue;
    const n = (v: unknown, d: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : d;
    out.push({
      color: r.color.toLowerCase(),
      tolerance: n(r.tolerance, DEFAULT_KEY.tolerance),
      softness: n(r.softness, DEFAULT_KEY.softness),
      mode: r.mode === 'contiguous' ? 'contiguous' : 'global',
      seeds: Array.isArray(r.seeds)
        ? (r.seeds as unknown[]).filter((v): v is number => typeof v === 'number')
        : [],
    });
  }
  return out;
}

function keysIssue(value: unknown, max: number): string | null {
  if (!Array.isArray(value)) return 'must be a list';
  if (value.length > max) return `can hold at most ${max} colors`;
  for (const k of value) {
    if (typeof k !== 'object' || k === null || Array.isArray(k)) return 'must be a list of keys';
    const r = k as Record<string, unknown>;
    if (typeof r.color !== 'string' || !HEX.test(r.color)) return 'colors must be #rrggbb';
    for (const f of ['tolerance', 'softness'] as const) {
      const v = r[f];
      if (v !== undefined && (typeof v !== 'number' || v < 0 || v > 100)) return `${f} must be 0 to 100`;
    }
    if (r.mode !== undefined && r.mode !== 'global' && r.mode !== 'contiguous') {
      return 'mode must be global or contiguous';
    }
    const seeds = r.seeds;
    if (
      seeds !== undefined &&
      (!Array.isArray(seeds) ||
        seeds.length % 2 !== 0 ||
        seeds.some((v) => typeof v !== 'number' || v < 0 || v > 1))
    ) {
      return 'seeds must be pairs of numbers from 0 to 1';
    }
  }
  return null;
}
export type Params = Record<string, ParamValue>;

const num = (
  key: string,
  label: string,
  min: number,
  max: number,
  def: number,
  step = 1,
  unit?: string,
  when?: ParamCondition,
): ParamSpec => ({ kind: 'number', key, label, min, max, step, default: def, unit, when });

/** Whether a parameter applies at the adjustment's current settings. */
export function paramVisible(adj: Adjustment, spec: ParamSpec): boolean {
  if (!spec.when) return true;
  const other = ADJUSTMENT_DEFS[adj.type]?.params.find((p) => p.key === spec.when!.key);
  const value = adj.params[spec.when.key] ?? (other && 'default' in other ? other.default : undefined);
  return spec.when.values.includes(String(value));
}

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
  colorToTransparent: {
    type: 'colorToTransparent',
    label: 'Color to transparent',
    category: 'transparency',
    spatial: true,
    params: [
      { kind: 'keys', key: 'keys', label: 'Key colors', max: MAX_KEYS, default: [] },
      num('despill', 'Despill', 0, 100, 0, 1, '%'),
      num('choke', 'Choke / expand', -10, 10, 0, 0.5, 'px'),
    ],
  },
  halftone: {
    type: 'halftone',
    label: 'Halftone',
    category: 'tone',
    params: [
      {
        kind: 'choice',
        key: 'pattern',
        label: 'Pattern',
        default: 'dots',
        options: [
          { value: 'dots', label: 'Dots' },
          { value: 'lines', label: 'Lines' },
        ],
      },
      num('size', 'Cell size', 2, 64, 6, 0.5, 'px'),
      num('angle', 'Angle', -90, 90, 45, 1, '°'),
      {
        kind: 'choice',
        key: 'mode',
        label: 'Ink',
        default: 'mono',
        options: [
          { value: 'mono', label: 'Black ink' },
          { value: 'color', label: 'Color (one screen per channel)' },
        ],
      },
    ],
  },
  selectiveColor: {
    type: 'selectiveColor',
    label: 'Selective color',
    category: 'color',
    params: [
      { kind: 'color', key: 'color', label: 'Target color', default: '#c81e1e' },
      {
        kind: 'choice',
        key: 'mode',
        label: 'Mode',
        default: 'splash',
        options: [
          { value: 'splash', label: 'Color splash' },
          { value: 'mono', label: 'Mono tint' },
          { value: 'isolate', label: 'Isolate' },
        ],
      },
      num('amount', 'Strength', 0, 100, 100, 1, '%'),
      num('contrast', 'Contrast boost', 0, 100, 0, 1, '%', { key: 'mode', values: ['splash'] }),
      {
        kind: 'choice',
        key: 'isolate',
        label: 'Other pixels become',
        default: 'white',
        options: [
          { value: 'white', label: 'White' },
          { value: 'black', label: 'Black' },
          { value: 'transparent', label: 'Transparent' },
        ],
        when: { key: 'mode', values: ['isolate'] },
      },
      num('hueRange', 'Hue range', 0, 180, 25, 1, '°'),
      num('saturation', 'Saturation tolerance', 0, 100, 60, 1, '%'),
      num('lightness', 'Lightness tolerance', 0, 100, 70, 1, '%'),
      num('falloff', 'Falloff', 0, 100, 30, 1, '%'),
    ],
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
    } else if (spec.kind === 'keys') {
      const issue = keysIssue(v, spec.max);
      if (issue) return `${def.label}: ${spec.label} ${issue}`;
    } else if (spec.kind === 'color') {
      if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v))
        return `${def.label}: ${spec.label} must be #rrggbb`;
    } else if (typeof v !== 'boolean') {
      return `${def.label}: ${spec.label} must be true or false`;
    }
  }
  return null;
}

/** A string parameter (choice or color), falling back to its default. */
export function strParam(adj: Adjustment, key: string): string {
  const spec = ADJUSTMENT_DEFS[adj.type]?.params.find((p) => p.key === key);
  const v = adj.params[key];
  if (spec?.kind === 'choice') return spec.options.some((o) => o.value === v) ? (v as string) : spec.default;
  if (spec?.kind === 'color') return typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : spec.default;
  return typeof v === 'string' ? v : '';
}

export interface AdjustmentPreset {
  id: string;
  label: string;
  type: AdjustmentType;
  params: Params;
}

/** Ready-made selective color looks. */
export const SELECTIVE_COLOR_PRESETS: AdjustmentPreset[] = [
  {
    id: 'noir-red',
    label: 'Noir red',
    type: 'selectiveColor',
    params: {
      color: '#c81e1e',
      mode: 'splash',
      amount: 100,
      contrast: 35,
      hueRange: 22,
      saturation: 55,
      lightness: 60,
      falloff: 35,
    },
  },
  {
    id: 'blue-night',
    label: 'Blue night',
    type: 'selectiveColor',
    params: {
      color: '#2f5fb8',
      mode: 'mono',
      amount: 100,
      hueRange: 30,
      saturation: 60,
      lightness: 70,
      falloff: 40,
    },
  },
  {
    id: 'golden-flashback',
    label: 'Golden flashback',
    type: 'selectiveColor',
    params: {
      color: '#d9a441',
      mode: 'mono',
      amount: 85,
      hueRange: 25,
      saturation: 60,
      lightness: 70,
      falloff: 40,
    },
  },
  {
    id: 'toxic-green',
    label: 'Toxic green',
    type: 'selectiveColor',
    params: {
      color: '#4cd137',
      mode: 'splash',
      amount: 100,
      contrast: 20,
      hueRange: 35,
      saturation: 60,
      lightness: 70,
      falloff: 40,
    },
  },
  {
    id: 'ink-only',
    label: 'Ink only (black)',
    type: 'selectiveColor',
    params: {
      color: '#000000',
      mode: 'isolate',
      isolate: 'white',
      amount: 100,
      hueRange: 180,
      saturation: 100,
      lightness: 30,
      falloff: 20,
    },
  },
];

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
    case 'colorToTransparent':
      return colorKeys(adj).every((k) => k.mode === 'contiguous' && !k.seeds.length);
    case 'selectiveColor':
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
