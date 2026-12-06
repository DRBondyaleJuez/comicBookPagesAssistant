import { createComic, expect, test } from './fixtures';

test('home shows an empty state, then the created comic', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Start your first comic' })).toBeVisible();
  await createComic(page, { name: 'Moon Harbor', chapters: 3, pages: 2 });
  await page.getByRole('button', { name: 'All comics' }).click();
  await expect(page.getByRole('heading', { name: 'Moon Harbor' })).toBeVisible();
  await expect(page.getByText('6 pages · 3 chapters')).toBeVisible();
});

test('wizard validates the title and padding', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New comic' }).first().click();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  await page.getByLabel('Title').fill('Bad padding');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: /A4/ }).click();
  await page.getByLabel('Top').fill('200');
  await page.getByLabel('Top').press('Tab');
  await page.getByLabel('Bottom').fill('200');
  await page.getByLabel('Bottom').press('Tab');
  await expect(page.getByRole('alert')).toContainText('taller than the page');
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
});

test('duplicate, rename and delete with undo', async ({ page }) => {
  await createComic(page, { name: 'Alpha' });
  await page.getByRole('button', { name: 'All comics' }).click();

  await page.getByRole('button', { name: 'More actions for Alpha' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { name: 'Alpha (copy)' })).toBeVisible();

  await page.getByRole('button', { name: 'More actions for Alpha (copy)' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Project name').fill('Beta');
  await page.getByLabel('Project name').press('Enter');
  await expect(page.getByRole('heading', { name: 'Beta' })).toBeVisible();

  await page.getByRole('button', { name: 'More actions for Beta' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Beta' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Beta' })).toBeVisible();
});

test('search filters projects', async ({ page }) => {
  await createComic(page, { name: 'Red Sky' });
  await page.getByRole('button', { name: 'All comics' }).click();
  await page.getByRole('button', { name: 'New comic' }).first().click();
  await page.getByLabel('Title').fill('Blue Sea');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Create comic' }).click();
  await page.getByRole('button', { name: 'All comics' }).click();
  await page.getByPlaceholder('Search').fill('blue');
  await expect(page.getByRole('heading', { name: 'Blue Sea' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Red Sky' })).toHaveCount(0);
});
