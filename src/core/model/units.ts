/**
 * All geometry is stored in millimetres. These helpers convert at the edges
 * (UI fields, export sizes). Pixels depend on the project's DPI.
 */
export type Unit = 'mm' | 'in' | 'px';

export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;

export function toMm(value: number, unit: Unit, dpi: number): number {
  switch (unit) {
    case 'mm':
      return value;
    case 'in':
      return value * MM_PER_INCH;
    case 'px':
      return (value / dpi) * MM_PER_INCH;
  }
}

export function fromMm(mm: number, unit: Unit, dpi: number): number {
  switch (unit) {
    case 'mm':
      return mm;
    case 'in':
      return mm / MM_PER_INCH;
    case 'px':
      return (mm / MM_PER_INCH) * dpi;
  }
}

/** Typographic points (1/72 in) to millimetres. */
export const ptToMm = (pt: number) => (pt / PT_PER_INCH) * MM_PER_INCH;
export const mmToPt = (mm: number) => (mm / MM_PER_INCH) * PT_PER_INCH;

/** Pixel size of a length at a DPI, rounded to whole pixels. */
export const mmToPixels = (mm: number, dpi: number) => Math.round(fromMm(mm, 'px', dpi));

export const UNIT_PRECISION: Record<Unit, number> = { mm: 1, in: 3, px: 0 };

export function formatLength(mm: number, unit: Unit, dpi: number, precision = UNIT_PRECISION[unit]): string {
  const v = fromMm(mm, unit, dpi);
  return `${Number(v.toFixed(precision))} ${unit}`;
}
