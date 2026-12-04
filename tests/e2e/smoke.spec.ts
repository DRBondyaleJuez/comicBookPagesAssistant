import { expect, test } from '@playwright/test';

test('editor shell loads with an in-memory project', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Comic Book Panel Manager/);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toContainText('Chapter 1');
  await expect(page.getByRole('img', { name: 'Page preview' })).toBeVisible();
  await expect(page.getByText('8 pages · 2 chapters')).toBeVisible();
});

test('adding a page can be undone and redone', async ({ page }) => {
  await page.goto('/');
  const status = page.getByText(/\d+ pages · \d+ chapters/);
  await expect(status).toHaveText('8 pages · 2 chapters');

  await page.getByRole('button', { name: 'Add page after current' }).click();
  await expect(status).toHaveText('9 pages · 2 chapters');

  await page.getByRole('button', { name: 'Undo add page' }).click();
  await expect(status).toHaveText('8 pages · 2 chapters');

  await page.keyboard.press('Control+y');
  await expect(status).toHaveText('9 pages · 2 chapters');
});

test('renaming the project goes through the command history', async ({ page }) => {
  await page.goto('/');
  const name = page.getByLabel('Project name');
  await name.fill('Night Shift');
  await name.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo rename project' })).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(name).toHaveValue('Untitled comic');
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
