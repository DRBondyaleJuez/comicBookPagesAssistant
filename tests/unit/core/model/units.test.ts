import { describe, expect, it } from 'vitest';
import { formatLength, fromMm, mmToPixels, mmToPt, ptToMm, toMm } from '@core/model';

describe('unit conversion', () => {
  it('converts inches and mm', () => {
    expect(toMm(1, 'in', 300)).toBeCloseTo(25.4);
    expect(fromMm(25.4, 'in', 300)).toBeCloseTo(1);
  });

  it('converts pixels using DPI', () => {
    expect(toMm(300, 'px', 300)).toBeCloseTo(25.4);
    expect(fromMm(25.4, 'px', 600)).toBeCloseTo(600);
    expect(mmToPixels(168.275, 300)).toBe(1988);
  });

  it('round-trips every unit', () => {
    for (const unit of ['mm', 'in', 'px'] as const) {
      expect(fromMm(toMm(123.456, unit, 150), unit, 150)).toBeCloseTo(123.456, 9);
    }
  });

  it('converts typographic points', () => {
    expect(ptToMm(72)).toBeCloseTo(25.4);
    expect(mmToPt(ptToMm(9))).toBeCloseTo(9);
  });

  it('formats lengths with unit precision', () => {
    expect(formatLength(25.4, 'in', 300)).toBe('1 in');
    expect(formatLength(12.345, 'mm', 300)).toBe('12.3 mm');
    expect(formatLength(25.4, 'px', 300)).toBe('300 px');
  });
});
