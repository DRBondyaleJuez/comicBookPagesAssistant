import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';

const list = (page: Page) => page.getByRole('tree', { name: 'Page list' });
const options = (page: Page) => list(page).getByRole('treeitem', { level: 2 });
const status = (page: Page) => page.getByText(/\d+ pages? · \d+ chapters?/);
const ids = (page: Page) =>
  options(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-page-id')));

test('shift-select several pages, delete them and undo from the toast', async ({ page }) => {
  await createComic(page);
  await options(page).nth(0).click();
  await options(page)
    .nth(2)
    .click({ modifiers: ['Shift'] });
  await expect(page.getByText('3 selected')).toBeVisible();

  await page.keyboard.press('Delete');
  await expect(status(page)).toHaveText('5 pages · 2 chapters');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(status(page)).toHaveText('8 pages · 2 chapters');
});

test('dragging a page reorders it in one undo step', async ({ page }) => {
  await createComic(page);
  const before = await ids(page);
  const target = options(page).nth(2);
  const box = (await target.boundingBox())!;
  await options(page)
    .nth(0)
    .dragTo(target, { targetPosition: { x: 20, y: box.height - 4 } });
  await expect.poll(() => ids(page)).toEqual([before[1], before[2], before[0], ...before.slice(3)]);

  await page.keyboard.press('Control+z');
  await expect.poll(() => ids(page)).toEqual(before);
});

test('dragging a chapter header reorders chapters', async ({ page }) => {
  await createComic(page, { chapters: 2, pages: 2 });
  const before = await ids(page);
  const headers = list(page).locator('[data-chapter-id]');
  // Dropping a chapter right where it is changes nothing.
  await headers.nth(1).dragTo(options(page).nth(3));
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();
  await headers.nth(0).dragTo(options(page).nth(3), { targetPosition: { x: 20, y: 10 } });
  await expect.poll(() => ids(page)).toEqual([...before.slice(2), ...before.slice(0, 2)]);
});

test('context menu moves a page to another chapter', async ({ page }) => {
  await createComic(page);
  const before = await ids(page);
  await options(page).nth(0).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Chapter 2' }).click();
  await expect.poll(() => ids(page)).toEqual([...before.slice(1), before[0]]);
});

test('keyboard: arrows, duplicate, move and collapse', async ({ page }) => {
  await createComic(page);
  const before = await ids(page);
  await options(page).nth(0).click();
  await page.keyboard.press('ArrowDown');
  await expect(options(page).nth(1)).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('Control+Shift+ArrowUp');
  await expect.poll(() => ids(page)).toEqual([before[1], before[0], ...before.slice(2)]);

  await page.keyboard.press('Control+d');
  await expect(status(page)).toHaveText('9 pages · 2 chapters');

  await page.getByRole('button', { name: 'Collapse Chapter 1' }).click();
  await expect(options(page)).toHaveCount(4);
});
