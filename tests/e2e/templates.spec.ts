import { createComic, expect, test } from './fixtures';
import { settle, type Win } from './canvas-helpers';

type TemplateWin = Win & {
  cbpmStore: Win['cbpmStore'] & {
    project: {
      pages: Record<string, { layout: { panels: unknown[] } }>;
      templates: { name: string }[];
    };
  };
};

const panelCount = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const w = window as unknown as TemplateWin;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.panels.length;
  });

test('apply templates from the gallery, confirm replacing, save my own', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await page.getByRole('button', { name: 'Layout templates' }).click();
  const drawer = page.getByRole('complementary', { name: 'Layout templates' });
  await expect(drawer).toBeVisible();

  // An empty page takes a template straight away.
  await drawer.getByRole('button', { name: 'Apply 2 × 2' }).click();
  await expect.poll(() => panelCount(page)).toBe(4);

  // Replacing a layout asks first.
  await drawer.getByPlaceholder('Search templates').fill('nine');
  await drawer.getByRole('button', { name: 'Apply 3 × 3 nine-panel' }).click();
  await expect(page.getByRole('dialog', { name: 'Replace page layout?' })).toBeVisible();
  await page.getByRole('button', { name: 'Replace layout' }).click();
  await expect.poll(() => panelCount(page)).toBe(9);
  await page.keyboard.press('Control+z');
  await expect.poll(() => panelCount(page)).toBe(4);

  // Categories and favorites.
  await drawer.getByPlaceholder('Search templates').fill('');
  await drawer.getByRole('button', { name: 'Manga', exact: true }).click();
  await expect(drawer.getByRole('button', { name: 'Apply Vertical webtoon beats' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Apply 2 rows' })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Favorite Vertical webtoon beats' }).click();
  await drawer.getByRole('button', { name: 'Favorites', exact: true }).click();
  await expect(drawer.getByRole('button', { name: /^Apply / })).toHaveCount(1);

  // Save the current layout; it shows under Mine and lives in the project.
  await drawer.getByRole('button', { name: 'Save current layout as template' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save layout as template' });
  await dialog.getByLabel('Name').fill('Four up');
  await dialog.getByRole('button', { name: 'Save template' }).click();
  await expect(drawer.getByRole('button', { name: 'Apply Four up' })).toBeVisible();
  const names = await page.evaluate(() =>
    (window as unknown as TemplateWin).cbpmStore.project.templates.map((t) => t.name),
  );
  expect(names).toEqual(['Four up']);
});
