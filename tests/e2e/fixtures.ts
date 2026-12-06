import { test as base, expect, type Page } from '@playwright/test';

/** Every test starts with empty browser storage so tests don't affect each other. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('cbpm-test-cleared')) {
        sessionStorage.setItem('cbpm-test-cleared', '1');
        indexedDB.deleteDatabase('comic-book-panel-manager');
        localStorage.clear();
      }
    });
    await use(page);
  },
});

export { expect };

/** Creates a comic through the wizard and waits for the editor. */
export async function createComic(
  page: Page,
  { name = 'Test comic', chapters = 2, pages = 4 }: { name?: string; chapters?: number; pages?: number } = {},
) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New comic' }).first().click();
  await page.getByLabel('Title').fill(name);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Chapters', { exact: true }).fill(String(chapters));
  await page.getByLabel('Chapters', { exact: true }).press('Tab');
  await page.getByLabel('Pages per chapter').fill(String(pages));
  await page.getByLabel('Pages per chapter').press('Tab');
  await page.getByRole('button', { name: 'Create comic' }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
}
