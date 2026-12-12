import { expect, test } from './fixtures';
import { settle } from './canvas-helpers';

type ViewsWin = {
  cbpmStore: { project: { chapters: { pageIds: string[] }[] } };
  cbpmEditor: { currentPageId: string; spread: boolean };
};

const pageNumber = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const w = window as unknown as ViewsWin;
    return w.cbpmStore.project.chapters.flatMap((c) => c.pageIds).indexOf(w.cbpmEditor.currentPageId) + 1;
  });

/** Opens a fresh copy of the sample comic (6 pages with layouts) without the tour. */
async function openSample(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('cbpm.tour.done', '1'));
  await page.getByRole('button', { name: 'Sample comic', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await settle(page);
}

test('spread view shows the facing page, which can be edited, and onion skin', async ({ page }) => {
  await openSample(page);
  await page.getByRole('treeitem', { name: 'Page 2, The tower' }).click();
  await page.getByRole('application', { name: 'Page canvas' }).focus();

  // Page 1 sits alone, so page 2 faces page 3.
  await page.keyboard.press('Shift+S');
  const facing = page.getByTestId('facing-page');
  await expect(facing).toHaveAccessibleName('Edit page 3 (facing page)');
  await expect(facing.locator('img')).toBeVisible();
  const before = await facing.boundingBox();
  await facing.click();
  await expect.poll(() => pageNumber(page)).toBe(3);
  // Page 2 now faces from the left, where it was: the spread did not move.
  const left = page.getByTestId('facing-page');
  await expect(left).toHaveAccessibleName('Edit page 2 (facing page)');
  expect((await left.boundingBox())!.x).toBeLessThan(before!.x);

  // The setting moves where spreads start: now page 3 faces page 4.
  await page.getByRole('button', { name: 'Project settings' }).click();
  const firstAlone = page.getByRole('switch', { name: /Page 1 is a right-hand page/ });
  await expect(firstAlone).toBeChecked();
  await page.getByText('Page 1 is a right-hand page').click();
  await expect(firstAlone).not.toBeChecked();
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('facing-page')).toHaveAccessibleName('Edit page 4 (facing page)');

  // The view is remembered.
  await page.reload();
  await expect(page.getByTestId('facing-page')).toBeVisible();
  await page.getByRole('application', { name: 'Page canvas' }).focus();
  await page.keyboard.press('Shift+S');
  await expect(page.getByTestId('facing-page')).toBeHidden();

  // Onion skin: the previous page shows faintly over the current one.
  await page.getByRole('treeitem', { name: 'Page 3, Static' }).click();
  await page.getByRole('application', { name: 'Page canvas' }).focus();
  await page.keyboard.press('Shift+O');
  await expect(page.getByTestId('onion-skin')).toBeVisible();
  await page.keyboard.press('Shift+O');
  await expect(page.getByTestId('onion-skin')).toBeHidden();
});

test('chapter overview shows the pages and opens one', async ({ page }) => {
  await openSample(page);
  await page.getByRole('application', { name: 'Page canvas' }).focus();
  await page.keyboard.press('Shift+C');
  const overview = page.getByRole('region', { name: 'Chapter overview' });
  await expect(overview).toBeVisible();
  // Chapter 1 has three pages.
  await expect(overview.getByRole('button', { name: /^Open page/ })).toHaveCount(3);
  await overview.getByRole('combobox', { name: 'Chapter' }).selectOption({ label: 'All pages' });
  await expect(overview.getByRole('button', { name: /^Open page/ })).toHaveCount(6);
  await overview.getByRole('button', { name: 'Open page 5, Run' }).click();
  await expect(overview).toBeHidden();
  await expect.poll(() => pageNumber(page)).toBe(5);

  await page.keyboard.press('Shift+C');
  await expect(overview).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(overview).toBeHidden();
});

test('reader mode pages through the comic, in spreads and panel by panel', async ({ page }) => {
  await openSample(page);
  await page.keyboard.press('F5');
  const reader = page.getByTestId('reader');
  await expect(reader).toBeVisible();
  await expect(reader).toHaveAttribute('data-mode', 'single');
  await expect(reader.getByRole('img', { name: 'Page 1' })).toBeVisible();

  await page.keyboard.press('ArrowRight');
  await expect(reader.getByText('Page 2 of 6')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(reader.getByText('Page 1 of 6')).toBeVisible();

  // Two-page spreads: the cover alone, then 2–3.
  await page.keyboard.press('d');
  await expect(reader).toHaveAttribute('data-mode', 'double');
  await page.keyboard.press('ArrowRight');
  await expect(reader.getByText('Pages 2–3 of 6')).toBeVisible();
  await expect(reader.getByRole('img', { name: 'Page 3' })).toBeVisible();

  // Guided view goes back to single pages: whole page first, then each panel in reading order.
  await page.keyboard.press('g');
  await expect(reader).toHaveAttribute('data-mode', 'single');
  await expect(reader.getByText('Page 2 of 6')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(reader.getByText('Page 2 of 6 · panel 1 of 4')).toBeVisible();
  for (let i = 0; i < 3; i++) await page.keyboard.press(' ');
  await expect(reader.getByText('panel 4 of 4')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(reader.getByText('Page 3 of 6')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(reader.getByText('panel 4 of 4')).toBeVisible();

  // Closing opens the page being read.
  await reader.getByRole('button', { name: 'Close reader (Esc)' }).click();
  await expect(reader).toBeHidden();
  await expect.poll(() => pageNumber(page)).toBe(2);
});
