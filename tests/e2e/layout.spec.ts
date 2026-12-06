import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { clickAt, settle, toScreen, type Win } from './canvas-helpers';

interface PanelBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

type LayoutWin = Win & {
  cbpmPanels: (pageId: string) => { id: string; polygon: { x: number; y: number }[] }[];
  cbpmStore: Win['cbpmStore'] & {
    project: { pages: Record<string, { layout: { gutter: number; panels: unknown[]; edges: unknown[] } }> };
  };
};

/** Gutter-inset panel boxes on the current page, sorted top to bottom, then left to right. */
async function panels(page: Page): Promise<PanelBox[]> {
  const list = await page.evaluate(() => {
    const w = window as unknown as LayoutWin;
    return w.cbpmPanels(w.cbpmEditor.currentPageId).map((p) => {
      const xs = p.polygon.map((q) => q.x);
      const ys = p.polygon.map((q) => q.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { id: p.id, x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    });
  });
  return list.sort((a, b) => a.y - b.y || a.x - b.x);
}

const gutter = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as LayoutWin;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.gutter;
  });

const centerOf = (b: PanelBox) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

test('split into rows, split a row, drag the shared divider', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const g = await gutter(page);

  // Select the page's only panel and split it into three rows from the inspector.
  const [whole] = await panels(page);
  const c = centerOf(whole!);
  await clickAt(page, c.x, c.y);
  await expect(page.getByRole('button', { name: 'Split into 2 rows' })).toBeVisible();
  await page.getByLabel('Count').fill('3');
  await page.getByLabel('Count').press('Tab');
  await page.getByRole('button', { name: 'Split into 3 rows' }).click();
  await expect.poll(async () => (await panels(page)).length).toBe(3);

  // Split the middle row in two with the split tool (Tab makes the cut vertical).
  const rows = await panels(page);
  const middle = rows[1]!;
  await page.keyboard.press('s');
  const m = await toScreen(page, middle.x + middle.width * 0.4, middle.y + middle.height / 2);
  await page.mouse.move(m.x, m.y);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('status').filter({ hasText: 'vertically' })).toBeVisible();
  await page.keyboard.down('Control'); // no snapping, so the cut lands exactly here
  await page.mouse.click(m.x, m.y);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await panels(page)).length).toBe(4);

  const before = await panels(page);
  const [top, left, right, bottom] = before;
  expect(left!.y).toBeCloseTo(right!.y, 3);
  expect(right!.x - (left!.x + left!.width)).toBeCloseTo(g, 2);

  // Drag the divider between the top row and the middle row down by 12 mm.
  await page.keyboard.press('v');
  const dividerY = top!.y + top!.height + g / 2;
  const start = await toScreen(page, top!.x + top!.width * 0.75, dividerY);
  const end = await toScreen(page, top!.x + top!.width * 0.75, dividerY + 12);
  await page.mouse.move(start.x, start.y);
  await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(start.x, (start.y + end.y) / 2, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');

  await expect.poll(async () => (await panels(page))[0]!.height).toBeGreaterThan(top!.height + 6);
  const after = await panels(page);
  const moved = after[0]!.height - top!.height;
  expect(moved).toBeCloseTo(12, 0);
  // All three panels on the divider changed; the bottom row did not.
  for (const [i, b] of [1, 2].map((k) => [k, before[k]!] as const)) {
    expect(after[i]!.id).toBe(b.id);
    expect(after[i]!.y).toBeCloseTo(b.y + moved, 3);
    expect(after[i]!.height).toBeCloseTo(b.height - moved, 3);
  }
  expect(after[3]).toEqual(bottom);
  // Gutters are unchanged everywhere.
  expect(after[1]!.y - (after[0]!.y + after[0]!.height)).toBeCloseTo(g, 3);
  expect(after[3]!.y - (after[1]!.y + after[1]!.height)).toBeCloseTo(g, 3);
  expect(after[2]!.x - (after[1]!.x + after[1]!.width)).toBeCloseTo(g, 3);

  // Clicking a divider selects it; Delete merges the panels on both sides.
  const v = await toScreen(page, after[1]!.x + after[1]!.width + g / 2, after[1]!.y + after[1]!.height / 2);
  await page.mouse.click(v.x, v.y);
  await expect(page.getByRole('button', { name: 'Delete divider (merge panels)' })).toBeVisible();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await panels(page)).length).toBe(3);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await panels(page)).length).toBe(4);
});

test('panel styling from the inspector', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const [whole] = await panels(page);
  const c = centerOf(whole!);
  await clickAt(page, c.x, c.y);
  await page.getByLabel('Corner radius').fill('0.2');
  await page.getByLabel('Corner radius').press('Tab');
  await page.getByText('Background color', { exact: true }).click();
  const panel = () =>
    page.evaluate(() => {
      const w = window as unknown as LayoutWin;
      return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.panels[0] as {
        cornerRadius: number;
        fill: { type: string };
      };
    });
  await expect.poll(async () => (await panel()).fill.type).toBe('color');
  expect((await panel()).cornerRadius).toBeGreaterThan(0);
});
