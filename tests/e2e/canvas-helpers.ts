import type { Page } from '@playwright/test';
import { expect } from './fixtures';

export interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Layer = Box & {
  rotation: number;
  zLayer: string;
  name: string;
  visible: boolean;
  locked: boolean;
  type: string;
  children?: Layer[];
};

export type Win = {
  cbpmStore: {
    project: {
      chapters: { pageIds: string[] }[];
      pages: Record<string, { elements: Layer[] }>;
    };
    dispatch: (c: unknown) => unknown;
    history: { entries: { label: string }[]; index: number };
  };
  cbpmEditor: {
    zoom: number;
    panX: number;
    panY: number;
    viewportSize: { width: number };
    currentPageId: string;
    selectedElementIds: string[];
  };
};

export const stage = (page: Page) => page.getByRole('application', { name: 'Page canvas' });

export function shape(id: string, x: number, y: number, width: number, height: number) {
  return {
    id,
    type: 'shape',
    name: '',
    x,
    y,
    width,
    height,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    zLayer: 'above',
    shape: 'rect',
    points: [],
    cornerRadius: 0,
    actsAsPanel: false,
    curves: [],
    closed: true,
    blendMode: 'normal',
    shadow: null,
    knockout: false,
    fill: { type: 'color', color: '#4a90d9' },
    stroke: { color: '#111111', width: 0.5, dash: [] },
  };
}

export const view = (page: Page) =>
  page.evaluate(() => {
    const e = (window as unknown as Win).cbpmEditor;
    return `${e.viewportSize.width}:${e.zoom}:${e.panX}:${e.panY}`;
  });

/** Waits until the canvas has its size and the fitted view stops changing. */
export async function settle(page: Page) {
  await expect
    .poll(async () => {
      const a = await view(page);
      await page.waitForTimeout(150);
      return !a.startsWith('0:') && a === (await view(page));
    })
    .toBe(true);
}

/** Adds elements to the current page; by default rectangles A at (30, 40) 40×30 mm and B at (100, 120) 30×30 mm. */
export async function addShapes(
  page: Page,
  list: unknown[] = [shape('el_a', 30, 40, 40, 30), shape('el_b', 100, 120, 30, 30)],
) {
  await settle(page);
  await page.evaluate((elements) => {
    const w = window as unknown as Win;
    w.cbpmStore.dispatch({ type: 'element.add', payload: { pageId: w.cbpmEditor.currentPageId, elements } });
  }, list);
}

/** Top-level elements of the current page. */
export const elements = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Win;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.elements;
  });

export const selection = (page: Page) =>
  page.evaluate(() => [...(window as unknown as Win).cbpmEditor.selectedElementIds]);

/** Page mm to viewport px. */
export async function toScreen(page: Page, x: number, y: number) {
  const s = (await stage(page).boundingBox())!;
  const v = await page.evaluate(() => {
    const e = (window as unknown as Win).cbpmEditor;
    return { zoom: e.zoom, x: e.panX, y: e.panY };
  });
  return { x: s.x + v.x + x * v.zoom, y: s.y + v.y + y * v.zoom };
}

export async function clickAt(page: Page, x: number, y: number, modifiers: ('Shift' | 'Control')[] = []) {
  const p = await toScreen(page, x, y);
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(p.x, p.y);
  for (const m of modifiers) await page.keyboard.up(m);
}
