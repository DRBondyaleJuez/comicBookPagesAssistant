import { createComic, expect, test } from './fixtures';
import { settle } from './canvas-helpers';

type OnboardingWin = {
  cbpmStore: {
    project: {
      name: string;
      chapters: { pageIds: string[] }[];
      pages: Record<string, { layout: { panels: unknown[] } }>;
    };
  };
  cbpmEditor: { currentPageId: string; zoomMode: string; tool: string };
};

const editorState = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const w = window as unknown as OnboardingWin;
    const pageIds = w.cbpmStore.project.chapters.flatMap((c) => c.pageIds);
    return {
      tool: w.cbpmEditor.tool,
      zoomMode: w.cbpmEditor.zoomMode,
      pageNumber: pageIds.indexOf(w.cbpmEditor.currentPageId) + 1,
      panels: w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.panels.length,
    };
  });

test('the command palette runs actions, goes to pages and applies templates', async ({ page }) => {
  await createComic(page, { chapters: 2, pages: 3 });
  await settle(page);
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const search = palette.getByRole('combobox');

  await page.keyboard.press('Control+k');
  await expect(palette).toBeVisible();
  await search.fill('fit wid');
  await expect(palette.getByRole('option').first()).toContainText('Fit width');
  await search.press('Enter');
  await expect(palette).toBeHidden();
  await expect.poll(async () => (await editorState(page)).zoomMode).toBe('fitWidth');

  // A number goes to that page.
  await page.keyboard.press('Control+k');
  await search.fill('5');
  await expect(palette.getByRole('option').first()).toContainText('Page 5');
  await search.press('Enter');
  await expect.poll(async () => (await editorState(page)).pageNumber).toBe(5);

  // Templates apply to the current page.
  await page.keyboard.press('Control+k');
  await search.fill('template 2 × 2');
  await palette.getByRole('option', { name: /Apply template: 2 × 2/ }).click();
  await expect.poll(async () => (await editorState(page)).panels).toBe(4);

  // Recently run actions come first; arrows and Enter pick a result.
  await page.keyboard.press('Control+k');
  await expect(palette.getByRole('option').first()).toContainText('Fit width');
  await search.fill('split panels tool');
  await search.press('ArrowDown');
  await search.press('ArrowUp');
  await search.press('Enter');
  await expect.poll(async () => (await editorState(page)).tool).toBe('split');

  // The status bar explains the keys for the active tool.
  await expect(page.getByTestId('tool-hints')).toContainText('switch split direction');

  // Escape closes without running anything.
  await page.keyboard.press('Control+k');
  await search.fill('fit page');
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect.poll(async () => (await editorState(page)).zoomMode).toBe('fitWidth');
});

test('the cheat sheet lists shortcuts and rebinds them, and the change is kept', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });

  await page.keyboard.press('?');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Nudge the selection')).toBeVisible();

  // Rebind Select from V to Q; Esc while recording cancels without closing.
  const selectKeys = sheet.getByRole('button', { name: /^Select: V\. Change$/ });
  await selectKeys.click();
  await expect(sheet.getByText('Press keys…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeVisible();
  await selectKeys.click();
  await page.keyboard.press('q');
  await expect(sheet.getByRole('button', { name: /^Select: Q\. Change$/ })).toBeVisible();

  // Taking H from the hand tool moves it.
  await sheet.getByRole('button', { name: /^Text: T\. Change$/ }).click();
  await page.keyboard.press('h');
  await expect(sheet.getByRole('button', { name: /^Hand \(pan\): no shortcut\. Change$/ })).toBeVisible();
  await expect(page.getByText('That shortcut was taken from: Hand (pan)')).toBeVisible();

  // Search filters the list.
  await sheet.getByRole('searchbox', { name: 'Search shortcuts' }).fill('zoom');
  await expect(sheet.getByText('Zoom in')).toBeVisible();
  await expect(sheet.getByText('Bring forward')).toBeHidden();
  await sheet.getByRole('searchbox', { name: 'Search shortcuts' }).fill('');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  await page.keyboard.press('h');
  await expect.poll(async () => (await editorState(page)).tool).toBe('text');
  await page.keyboard.press('q');
  await expect.poll(async () => (await editorState(page)).tool).toBe('select');
  await page.keyboard.press('v');
  await expect.poll(async () => (await editorState(page)).tool).toBe('select');

  // Saved in settings: still there after a reload, and shown in tooltips' palette entries.
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await page.keyboard.press('h');
  await expect.poll(async () => (await editorState(page)).tool).toBe('text');
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox').fill('select tool');
  await expect(page.getByRole('option', { name: /Select tool/ }).locator('kbd')).toHaveText('Q');
  await page.keyboard.press('Escape');

  // Reset all brings the defaults back.
  await page.keyboard.press('?');
  await sheet.getByRole('button', { name: 'Reset all' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('h');
  await expect.poll(async () => (await editorState(page)).tool).toBe('hand');
});

test('first run: the sample comic opens with a tour', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Explore the sample comic with a one-minute tour' }).click();
  const tour = page.getByRole('dialog', { name: 'Welcome to the sample comic' });
  await expect(tour).toBeVisible();
  await expect(tour).toContainText('1 of 7');

  // The project is the sample comic: two chapters of three pages.
  const shape = await page.evaluate(() =>
    (window as unknown as OnboardingWin).cbpmStore.project.chapters.map((c) => c.pageIds.length),
  );
  expect(shape).toEqual([3, 3]);

  // Keys don't reach the editor while the tour is open.
  await page.keyboard.press('s');
  expect((await editorState(page)).tool).toBe('select');

  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('dialog', { name: 'Pages and chapters' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: 'Tools' })).toContainText('3 of 7');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('dialog', { name: 'Pages and chapters' })).toBeVisible();
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next' }).click();
  const last = page.getByRole('dialog', { name: 'Find anything' });
  await expect(last).toContainText('7 of 7');
  await last.getByRole('button', { name: 'Start editing' }).click();
  await expect(page.getByTestId('tour')).toBeHidden();

  // Done: the sample opens without the tour next time, and the Help menu can replay it.
  await page.getByRole('button', { name: 'All comics' }).click();
  await page.getByRole('button', { name: 'Sample comic', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(page.getByTestId('tour')).toBeHidden();
  await page.getByRole('button', { name: 'Help' }).click();
  await page.getByRole('menuitem', { name: 'Take the tour' }).click();
  await expect(page.getByRole('dialog', { name: 'Welcome to the sample comic' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tour')).toBeHidden();
});
