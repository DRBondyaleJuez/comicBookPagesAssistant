import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';

const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });
const sorterOptions = (page: Page) =>
  page.getByRole('tree', { name: 'Page list' }).getByRole('treeitem', { level: 2 });

async function tag(page: Page, group: string, value: string) {
  const field = inspector(page).getByLabel(group, { exact: true });
  await field.fill(value);
  await field.press('Enter');
}

test('page notes, status and tags with autocomplete', async ({ page }) => {
  await createComic(page, { chapters: 1, pages: 3 });
  const panel = inspector(page);

  await panel.getByRole('radio', { name: 'Inked' }).click();
  await expect(panel.getByRole('radio', { name: 'Inked' })).toHaveAttribute('aria-checked', 'true');

  await panel.getByLabel('Notes', { exact: true }).fill('# Opening\nRain on the **roof**');
  await panel.getByRole('button', { name: 'Preview' }).click();
  await expect(panel.getByLabel('Notes preview').locator('strong')).toHaveText('roof');
  await panel.getByRole('button', { name: 'Write' }).click();

  await tag(page, 'Characters', 'Ana, Rook');
  await expect(panel.getByRole('button', { name: 'Remove Ana' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Remove Rook' })).toBeVisible();

  // Tags used on other pages are suggested.
  await sorterOptions(page).nth(1).click();
  await panel.getByLabel('Characters', { exact: true }).fill('ro');
  await panel.getByRole('option', { name: 'Rook' }).click();
  await expect(panel.getByRole('button', { name: 'Remove Rook' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo edit tags' }).click();
  await expect(panel.getByRole('button', { name: 'Remove Rook' })).toHaveCount(0);
});

test('storyboard filters, outlines and reorders pages', async ({ page }) => {
  await createComic(page, { chapters: 2, pages: 2 });
  await tag(page, 'Characters', 'Ana');
  await tag(page, 'Events', 'Heist');
  await inspector(page).getByRole('radio', { name: 'Done' }).click();

  await page.getByRole('button', { name: 'Storyboard' }).click();
  const board = page.getByRole('region', { name: 'Storyboard' });
  const cards = board.locator('[data-page-id]');
  await expect(cards).toHaveCount(4);

  // Stats
  const stats = board.getByRole('region', { name: 'Project stats' });
  await expect(stats).toContainText('1 of 4 pages done');
  await expect(stats.getByRole('row', { name: /Ana/ })).toContainText('1');

  // Outline: synopsis and the events of the chapter
  await board.getByLabel('Synopsis for Chapter 1').fill('The crew plans the job.');
  await expect(board.getByRole('list', { name: 'Events in Chapter 1' })).toContainText('Heist');
  await expect(board.getByRole('list', { name: 'Events in Chapter 1' })).toContainText('p. 1');

  // Filters
  await board.getByRole('button', { name: /^Done/ }).click();
  await expect(cards).toHaveCount(1);
  await board.getByRole('button', { name: 'Clear filters' }).click();
  const filter = board.getByRole('combobox', { name: 'Filter by tag' });
  await filter.fill('Ana');
  await filter.press('Enter');
  await expect(cards).toHaveCount(1);
  await expect(board.getByText('1 of 4 pages', { exact: true })).toBeVisible();
  await board.getByRole('button', { name: 'Clear filters' }).click();
  await expect(cards).toHaveCount(4);

  // Drag the first card after the second.
  const ids = () => cards.evaluateAll((els) => els.map((el) => el.getAttribute('data-page-id')));
  const before = await ids();
  const target = cards.nth(1);
  const box = (await target.boundingBox())!;
  await cards.nth(0).dragTo(target, { targetPosition: { x: box.width - 6, y: box.height / 2 } });
  await expect.poll(ids).toEqual([before[1], before[0], before[2], before[3]]);

  // Double-click opens the page on the canvas.
  await cards.nth(2).dblclick();
  await expect(page.getByRole('application', { name: 'Page canvas' })).toBeVisible();
  await expect(sorterOptions(page).nth(2)).toHaveAttribute('aria-selected', 'true');
});
