import { createComic, expect, test } from './fixtures';

test('project settings change the page format with an adaptation choice', async ({ page }) => {
  await createComic(page, { name: 'Format test' });
  await page.getByRole('button', { name: 'Project settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Project settings' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Apply' })).toBeDisabled();

  // A name-only change does not ask about adaptation.
  await dialog.getByLabel('Name').fill('Format test 2');
  await expect(dialog.getByText('How should existing pages adapt?')).toHaveCount(0);

  await dialog.getByRole('button', { name: /A4/ }).click();
  await expect(dialog.getByText('How should existing pages adapt?')).toBeVisible();
  await expect(dialog.getByRole('img', { name: 'Keep positions preview' })).toBeVisible();
  await dialog.getByText('Keep positions').click();
  await dialog.getByRole('button', { name: 'Apply' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByLabel('Project name')).toHaveValue('Format test 2');
  await expect(page.getByRole('button', { name: 'Undo change page format' })).toBeEnabled();

  // One undo restores both the name and the format.
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('Project name')).toHaveValue('Format test');
  await page.getByRole('button', { name: 'Project settings' }).click();
  await expect(dialog.getByRole('button', { name: /A4/ })).toHaveAttribute('aria-pressed', 'false');
});

test('settings rejects padding that leaves no room', async ({ page }) => {
  await createComic(page);
  await page.getByRole('button', { name: 'Project settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Project settings' });
  await dialog.getByLabel('Top').fill('9999');
  await dialog.getByLabel('Top').press('Tab');
  await expect(dialog.getByRole('alert').first()).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Apply' })).toBeDisabled();
});
