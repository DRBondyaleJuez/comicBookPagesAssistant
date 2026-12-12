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

interface LayoutNode {
  id: string;
  x: number;
  y: number;
  constraint: { type: string };
}

const nodes = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as LayoutWin;
    const layout = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout as unknown as {
      nodes: LayoutNode[];
    };
    return layout.nodes;
  });

test('line tool draws bent dividers and T-junctions; nodes drag', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const [live] = await panels(page);
  const at = (fx: number, fy: number) =>
    toScreen(page, live!.x + live!.width * fx, live!.y + live!.height * fy);
  const click = async (fx: number, fy: number) => {
    const p = await at(fx, fy);
    await page.mouse.click(p.x, p.y);
  };

  // A bent divider: top border, a free corner, the right border.
  await page.keyboard.press('l');
  await expect(page.getByRole('status').filter({ hasText: 'start a line' })).toBeVisible();
  await click(0.4, 0);
  await click(0.4, 0.6);
  await expect(page.getByRole('status').filter({ hasText: 'Enter to finish' })).toBeVisible();
  await click(1, 0.6);
  await expect.poll(async () => (await panels(page)).length).toBe(2);

  // A second divider from the left border ends on the first one as a T-junction.
  await click(0, 0.3);
  await click(0.4, 0.3);
  await expect.poll(async () => (await panels(page)).length).toBe(3);
  expect((await nodes(page)).filter((n) => n.constraint.type === 'edge')).toHaveLength(1);

  // Drag the free corner 10 mm right; the T-junction slides along its divider.
  await page.keyboard.press('v');
  await page.keyboard.press('n');
  const corner = (await nodes(page)).find((n) => n.constraint.type === 'free')!;
  const tBefore = (await nodes(page)).find((n) => n.constraint.type === 'edge')!;
  const start = await toScreen(page, corner.x, corner.y);
  const end = await toScreen(page, corner.x + 10, corner.y);
  await page.mouse.move(start.x, start.y);
  await page.keyboard.down('Control'); // no snapping
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, start.y, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect
    .poll(async () => (await nodes(page)).find((n) => n.id === corner.id)!.x)
    .toBeCloseTo(corner.x + 10, 1);
  const tAfter = (await nodes(page)).find((n) => n.id === tBefore.id)!;
  expect(tAfter.x).toBeGreaterThan(tBefore.x);
  expect((await panels(page)).length).toBe(3);

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await nodes(page)).find((n) => n.id === corner.id)!.x)
    .toBeCloseTo(corner.x, 3);
});

test('row gutter ratio, bleeding panels and border looks', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const g = await gutter(page);
  const [whole] = await panels(page);
  const c = centerOf(whole!);
  await clickAt(page, c.x, c.y);
  await page.getByRole('button', { name: 'Split into 2 rows' }).click();
  await expect.poll(async () => (await panels(page)).length).toBe(2);

  // Rows ×2 doubles the gutter between rows.
  await page.getByRole('button', { name: 'Rows ×2' }).click();
  await expect
    .poll(async () => {
      const [top, bottom] = await panels(page);
      return bottom!.y - (top!.y + top!.height);
    })
    .toBeCloseTo(g * 2, 3);

  // The top panel bleeds off the page on its outer sides.
  const [top] = await panels(page);
  await clickAt(page, centerOf(top!).x, centerOf(top!).y);
  await expect(page.getByText('Page area')).toBeVisible();
  await page.getByRole('button', { name: 'Bleed all outer sides' }).click();
  const bleed = await page.evaluate(() => {
    const w = window as unknown as LayoutWin & { cbpmStore: { project: { settings: { bleed: number } } } };
    return w.cbpmStore.project.settings.bleed;
  });
  await expect.poll(async () => (await panels(page))[0]!.y).toBeCloseTo(-bleed, 3);
  expect((await panels(page))[0]!.x).toBeCloseTo(-bleed, 3);

  // Inked double border.
  await page.getByText('Double line', { exact: true }).click();
  const effect = () =>
    page.evaluate(() => {
      const w = window as unknown as LayoutWin;
      const layout = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout as unknown as {
        panels: { borderEffect: { double: boolean } }[];
      };
      return layout.panels.map((p) => p.borderEffect.double);
    });
  await expect.poll(effect).toContain(true);
});

test('panel styling from the inspector', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const [whole] = await panels(page);
  const c = centerOf(whole!);
  await clickAt(page, c.x, c.y);
  await page.getByLabel('Corner radius').fill('0.2');
  await page.getByLabel('Corner radius').press('Tab');
  await page.getByRole('radiogroup', { name: 'Fill' }).getByRole('radio', { name: 'Solid' }).click();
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
