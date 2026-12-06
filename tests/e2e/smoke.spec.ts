import { createComic, expect, test } from './fixtures';

const status = (page: import('@playwright/test').Page) => page.getByText(/\d+ pages? · \d+ chapters?/);

test('editor shell loads a new comic', async ({ page }) => {
  await createComic(page, { name: 'Night Shift' });
  await expect(page).toHaveTitle(/Comic Book Panel Manager/);
  await expect(page.getByRole('navigation', { name: 'Pages' })).toContainText('Chapter 1');
  await expect(page.getByRole('application', { name: 'Page canvas' })).toBeVisible();
  await expect(status(page)).toHaveText('8 pages · 2 chapters');
  await expect(page.getByLabel('Project name')).toHaveValue('Night Shift');
});

test('adding a page can be undone and redone', async ({ page }) => {
  await createComic(page);
  await expect(status(page)).toHaveText('8 pages · 2 chapters');
  await page.getByRole('button', { name: 'Add page after selection' }).click();
  await expect(status(page)).toHaveText('9 pages · 2 chapters');
  await page.getByRole('button', { name: 'Undo add page' }).click();
  await expect(status(page)).toHaveText('8 pages · 2 chapters');
  await page.keyboard.press('Control+y');
  await expect(status(page)).toHaveText('9 pages · 2 chapters');
});

test('renaming the project goes through the command history', async ({ page }) => {
  await createComic(page, { name: 'Original' });
  const name = page.getByLabel('Project name');
  await name.fill('Renamed');
  await name.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo rename project' })).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(name).toHaveValue('Original');
});

test('changes are saved and survive a reload', async ({ page }) => {
  await createComic(page);
  await page.getByRole('button', { name: 'Add page after selection' }).click();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.reload();
  await expect(status(page)).toHaveText('9 pages · 2 chapters');
});

test('theme toggle switches and persists', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  const before = await html.getAttribute('data-theme');
  await page.getByRole('button', { name: before === 'dark' ? 'Light theme' : 'Dark theme' }).click();
  const after = await html.getAttribute('data-theme');
  expect(after).not.toBe(before);
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', after!);
});

test('component gallery renders both themes', async ({ page }) => {
  await page.goto('/?gallery');
  await expect(page.getByRole('heading', { name: 'Components · dark' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Components · light' })).toBeVisible();
});
