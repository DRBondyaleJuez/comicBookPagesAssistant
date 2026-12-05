import { fromMm, toMm, type Unit } from '@core/model';

export interface RulerTick {
  /** Screen position along the ruler, in px. */
  pos: number;
  major: boolean;
  /** Label for major ticks, in the display unit. */
  label?: string;
}

const NICE = [1, 2, 5];

/** Smallest "nice" step (1, 2, 5 × 10^n) of at least `min`. */
export function niceStep(min: number): number {
  if (!(min > 0)) return 1;
  const exp = Math.floor(Math.log10(min));
  for (let e = exp; e <= exp + 1; e++) {
    for (const n of NICE) {
      const step = n * 10 ** e;
      if (step >= min - 1e-12) return step;
    }
  }
  return 10 ** (exp + 1);
}

/**
 * Ticks for a ruler covering screen px [0, length). `origin` is the screen
 * position of world 0 and `zoom` the screen px per mm. Labels are in `unit`.
 */
export function rulerTicks(
  length: number,
  origin: number,
  zoom: number,
  unit: Unit,
  dpi: number,
  minMajorPx = 64,
): RulerTick[] {
  // Screen px per display unit.
  const pxPerUnit = toMm(1, unit, dpi) * zoom;
  if (!(pxPerUnit > 0) || length <= 0) return [];
  const major = niceStep(minMajorPx / pxPerUnit);
  const minorCount = String(major).startsWith('2') ? 4 : 5;
  const minor = major / minorCount;
  const start = fromMm((0 - origin) / zoom, unit, dpi);
  const end = fromMm((length - origin) / zoom, unit, dpi);
  const ticks: RulerTick[] = [];
  const first = Math.floor(start / minor);
  const last = Math.ceil(end / minor);
  if (last - first > 5000) return [];
  const decimals = Math.max(0, -Math.floor(Math.log10(major) + 1e-9));
  for (let i = first; i <= last; i++) {
    const value = i * minor;
    const pos = origin + toMm(value, unit, dpi) * zoom;
    if (pos < -1 || pos > length + 1) continue;
    const isMajor = i % minorCount === 0;
    ticks.push(isMajor ? { pos, major: true, label: format(value, decimals) } : { pos, major: false });
  }
  return ticks;
}

function format(value: number, decimals: number): string {
  const v = Math.abs(value) < 1e-9 ? 0 : value;
  return v.toFixed(decimals);
}
