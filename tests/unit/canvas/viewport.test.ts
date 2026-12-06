import { describe, expect, it } from 'vitest';
import { constrainPan, fitRect, fitWidth, screenToWorld, worldToScreen, zoomAt } from '@canvas/viewport';
import { niceStep, rulerTicks } from '@canvas/rulers';

describe('viewport', () => {
  it('converts between world and screen', () => {
    const view = { zoom: 2, x: 10, y: 20 };
    const p = { x: 5, y: 7 };
    expect(worldToScreen(view, p)).toEqual({ x: 20, y: 34 });
    expect(screenToWorld(view, worldToScreen(view, p))).toEqual(p);
  });

  it('zooms around an anchor point', () => {
    const view = { zoom: 1, x: 0, y: 0 };
    const anchor = { x: 100, y: 50 };
    const before = screenToWorld(view, anchor);
    const next = zoomAt(view, anchor, 4);
    expect(screenToWorld(next, anchor).x).toBeCloseTo(before.x);
    expect(screenToWorld(next, anchor).y).toBeCloseTo(before.y);
  });

  it('fits a page and its width', () => {
    const page = { x: -3, y: -3, width: 216, height: 303 };
    const screen = { width: 800, height: 600 };
    const fit = fitRect(page, screen, 40);
    expect(fit.zoom).toBeCloseTo(520 / 303);
    const center = worldToScreen(fit, { x: page.x + page.width / 2, y: page.y + page.height / 2 });
    expect(center.x).toBeCloseTo(400);
    expect(center.y).toBeCloseTo(300);
    const wide = fitWidth(page, screen, 40);
    expect(wide.zoom).toBeCloseTo(720 / 216);
    expect(worldToScreen(wide, { x: page.x, y: page.y }).y).toBeCloseTo(40);
  });

  it('keeps part of the page on screen', () => {
    const page = { x: 0, y: 0, width: 100, height: 100 };
    const away = constrainPan({ zoom: 1, x: -1000, y: 5000 }, page, { width: 800, height: 600 }, 80);
    expect(away.x + 100).toBeCloseTo(80);
    expect(away.y).toBeCloseTo(600 - 80);
  });
});

describe('rulers', () => {
  it('picks nice steps', () => {
    expect(niceStep(0.7)).toBe(1);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(13)).toBe(20);
    expect(niceStep(0.03)).toBeCloseTo(0.05);
  });

  it('labels major ticks in the display unit', () => {
    // 4 px per mm, origin at 50 px: 10 mm majors (40 px) are too close, so 20 mm.
    const ticks = rulerTicks(400, 50, 4, 'mm', 300, 64);
    const majors = ticks.filter((t) => t.major);
    expect(majors[0]).toEqual({ pos: 50, major: true, label: '0' });
    expect(majors[1]?.label).toBe('20');
    expect(majors[1]?.pos).toBeCloseTo(130);
    expect(ticks.some((t) => !t.major)).toBe(true);
  });

  it('works in inches with fractional labels', () => {
    const ticks = rulerTicks(300, 0, 1, 'in', 300, 64);
    const labels = ticks.filter((t) => t.major).map((t) => t.label);
    // 1 px per mm → 25.4 px per inch, so majors every 5 inches.
    expect(labels.slice(0, 3)).toEqual(['0', '5', '10']);
    const fine = rulerTicks(300, 0, 400, 'in', 300, 64);
    expect(fine.filter((t) => t.major)[1]?.label).toBe('0.01');
  });
});
