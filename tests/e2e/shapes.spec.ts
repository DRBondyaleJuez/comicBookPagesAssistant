import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { elements, settle, toScreen, type Layer } from './canvas-helpers';

type ShapeLayer = Layer & {
  shape: string;
  points: { x: number; y: number }[];
  fill: { type: string };
};

const shapes = async (page: Page) => (await elements(page)) as ShapeLayer[];

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await toScreen(page, ...from);
  const b = await toScreen(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

async function click(page: Page, x: number, y: number, count = 1) {
  const p = await toScreen(page, x, y);
  await page.mouse.click(p.x, p.y, { clickCount: count });
}

test('draw rectangles and polygons, style them and edit points', async ({ page }) => {
  await createComic(page);
  await settle(page);

  // R picks the rectangle; dragging draws it and selects it.
  await page.keyboard.press('r');
  await expect(page.getByRole('button', { name: /Shapes: Rectangle/ })).toBeVisible();
  await drag(page, [20, 20], [60, 50]);
  await expect.poll(async () => (await shapes(page)).length).toBe(1);
  const rect = (await shapes(page))[0]!;
  expect(rect.shape).toBe('rect');
  expect(rect.width).toBeCloseTo(40, 0);
  expect(rect.height).toBeCloseTo(30, 0);

  // The inspector switches the fill to a gradient.
  await page.getByRole('radiogroup', { name: 'Fill' }).getByRole('radio', { name: 'Gradient' }).click();
  await expect.poll(async () => (await shapes(page))[0]!.fill.type).toBe('gradient');

  // Y draws a polygon corner by corner; clicking the first corner closes it.
  await page.keyboard.press('y');
  await click(page, 100, 100);
  await click(page, 140, 100);
  await click(page, 120, 140);
  await click(page, 100, 100);
  await expect.poll(async () => (await shapes(page)).length).toBe(2);
  const poly = (await shapes(page))[1]!;
  expect(poly.shape).toBe('polygon');
  expect(poly.points).toHaveLength(3);

  // Double-click with the select tool edits its points; drag the tip down.
  await page.keyboard.press('v');
  await click(page, 120, 110, 2);
  await expect(page.getByText(/Drag points/)).toBeVisible();
  await drag(page, [120, 140], [120, 160]);
  await expect.poll(async () => (await shapes(page))[1]!.height).toBeCloseTo(60, 0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await shapes(page))[1]!.height).toBeCloseTo(40, 0);
});
