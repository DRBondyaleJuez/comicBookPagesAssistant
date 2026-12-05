import { test as base } from '@playwright/test';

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

export { expect } from '@playwright/test';
