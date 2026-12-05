import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';

const stage = (page: Page) => page.getByRole('application', { name: 'Page canvas' });
const zoomText = (page: Page) => page.getByRole('contentinfo').getByText(/^\d+%$/);

async function zoomPercent(page: Page): Promise<number> {
  return Number((await zoomText(page).textContent())?.replace('%', ''));
}

test('ctrl+wheel zooms around the cursor and Shift+1 fits again', async ({ page }) => {
  await createComic(page);
  const fit = await zoomPercent(page);
  const box = (await stage(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -400);
  await page.keyboard.up('Control');
  await expect.poll(() => zoomPercent(page)).toBeGreaterThan(fit);

  await page.keyboard.press('Shift+Digit1');
  await expect.poll(() => zoomPercent(page)).toBe(fit);
  await page.keyboard.press('Shift+Digit0');
  await expect(zoomText(page)).toHaveText('100%');
});

test('the cursor readout shows page coordinates', async ({ page }) => {
  await createComic(page);
  const box = (await stage(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByLabel('Cursor position')).not.toHaveText('–');
});

test('drag a guide out of a ruler, then back to remove it', async ({ page }) => {
  await createComic(page);
  const ruler = page.getByLabel(/^Horizontal ruler/);
  const r = (await ruler.boundingBox())!;
  const s = (await stage(page).boundingBox())!;
  const x = s.x + s.width / 2;
  const y = s.y + s.height / 2;

  await page.mouse.move(x, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo add guide' })).toBeEnabled();

  await page.getByRole('button', { name: 'View options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Clear page guides (1)' })).toBeEnabled();
  await page.keyboard.press('Escape');

  // Drag the guide itself back onto the ruler.
  await page.mouse.move(x - 40, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, r.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo remove guide' })).toBeEnabled();
});

test('overlays toggle from the View menu and persist', async ({ page }) => {
  await createComic(page);
  await page.getByRole('button', { name: 'View options' }).click();
  await page.getByRole('menuitem', { name: 'Grid', exact: true }).click();
  await page.reload();
  await expect(stage(page)).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cbpm.editor.layout') ?? '{}'));
  expect(saved.overlays.grid).toBe(true);
  await page.getByRole('button', { name: 'View options' }).click();
  await page.getByRole('menuitem', { name: 'Rulers' }).click();
  await expect(page.getByLabel(/^Horizontal ruler/)).toHaveCount(0);
});
