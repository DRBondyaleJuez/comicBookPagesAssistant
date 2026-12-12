import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { clickAt, elements, settle, toScreen, type Layer, type Win } from './canvas-helpers';

type PlacedLayer = Layer & { type: string; containment: string; containerPanelId?: string };

type PanelWin = Win & {
  cbpmPanels: (pageId: string) => { id: string; polygon: { x: number; y: number }[] }[];
};

/** Panel ids and centers on the current page, top to bottom. */
const panels = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as PanelWin;
    return w
      .cbpmPanels(w.cbpmEditor.currentPageId)
      .map((p) => {
        const xs = p.polygon.map((q) => q.x);
        const ys = p.polygon.map((q) => q.y);
        return {
          id: p.id,
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          y: (Math.min(...ys) + Math.max(...ys)) / 2,
          top: Math.min(...ys),
        };
      })
      .sort((a, b) => a.y - b.y);
  });

const caption = async (page: Page) =>
  ((await elements(page)) as PlacedLayer[]).find((e) => e.type === 'balloon')!;

test('captions attach to the panel they are on and switch between float, contain and clip', async ({
  page,
}) => {
  await createComic(page);
  await settle(page);

  // Split the page into two rows.
  const [whole] = await panels(page);
  await clickAt(page, whole!.x, whole!.y);
  await page.getByRole('button', { name: 'Split into 2 rows' }).click();
  await expect.poll(async () => (await panels(page)).length).toBe(2);
  const [, bottom] = await panels(page);
  await page.keyboard.press('Escape');

  // A caption placed in the bottom row is kept inside it.
  await page.getByRole('button', { name: /^Balloons/ }).click();
  await page.getByRole('menuitem', { name: 'Caption' }).click();
  const at = await toScreen(page, bottom!.x, bottom!.top + 2);
  await page.mouse.click(at.x, at.y);
  await page.keyboard.type('Meanwhile');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await caption(page))?.containment).toBe('contain');
  const placed = await caption(page);
  expect(placed.containerPanelId).toBe(bottom!.id);
  // It was pushed down inside the panel's top edge.
  expect(placed.y).toBeGreaterThan(bottom!.top);
  await expect(page.getByText('In panel 2')).toBeVisible();

  // Clip it by the panel edge instead, then let it float.
  await page.getByRole('button', { name: 'Clip by panel edge' }).click();
  await expect.poll(async () => (await caption(page)).containment).toBe('clip');
  expect((await caption(page)).containerPanelId).toBe(bottom!.id);
  await page.getByRole('button', { name: 'Float above panels' }).click();
  await expect.poll(async () => (await caption(page)).containment).toBe('float');
  expect((await caption(page)).containerPanelId).toBeUndefined();
});
