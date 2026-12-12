import { readFile } from 'node:fs/promises';
import { createComic, expect, test } from './fixtures';
import { settle } from './canvas-helpers';
import type { Page } from '@playwright/test';

type Win = {
  __full: boolean;
  cbpm: Record<string, (input: unknown) => Promise<unknown>>;
  cbpmEditor: { currentPageId: string };
  cbpmStore: { project: { name: string } };
  cbpmRenderer: { update(): void };
};

/** Lets a test fill the browser's storage: while `__full` is set, writes are refused like the real thing. */
const limitStorage = (page: Page) =>
  page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      if ((window as unknown as Win).__full) throw new DOMException('No room', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
const setFull = (page: Page, full: boolean) =>
  page.evaluate((v) => ((window as unknown as Win).__full = v), full);
const addText = (page: Page, text: string) =>
  page.evaluate((t) => {
    const w = window as unknown as Win;
    return w.cbpm.addText!({ pageId: w.cbpmEditor.currentPageId, text: t, x: 60, y: 60 }).catch(String);
  }, text);

test('a full browser shows what to do and offers the comic as a file', async ({ page }) => {
  await limitStorage(page);
  await createComic(page, { name: 'Heavy comic' });
  await settle(page);
  await setFull(page, true);
  await addText(page, 'Not saved');

  const notice = page.getByTestId('storage-full');
  await expect(notice).toContainText('Your latest changes are not saved yet');
  await expect(page.getByRole('complementary', { name: 'Comic weight' })).toBeVisible();
  await expect(page.getByTestId('save-state')).toContainText('Could not save');

  // The file is complete, with the change the browser could not keep.
  const download = page.waitForEvent('download');
  await notice.getByRole('button', { name: 'Save a copy as .cbpm' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Heavy comic.cbpm');
  expect((await readFile(await file.path())).byteLength).toBeGreaterThan(1000);

  // Still full, with the dashboard closed: the status bar leads back.
  await page.getByRole('button', { name: 'Close comic weight' }).click();
  await page.getByTestId('save-state').click();
  await expect(notice).toBeVisible();

  // With room again, saving works and the notice goes away.
  await setFull(page, false);
  await notice.getByRole('button', { name: 'Try saving again' }).click();
  await expect(notice).toBeHidden();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await settle(page);
  await expect
    .poll(() => page.evaluate(() => JSON.stringify((window as unknown as Win).cbpmStore.project)))
    .toContain('Not saved');
});

test('an image that does not fit says so', async ({ page }) => {
  await limitStorage(page);
  await createComic(page);
  await settle(page);
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await setFull(page, true);
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(40, 30);
    canvas.getContext('2d')!.fillRect(0, 0, 40, 30);
    const data = new DataTransfer();
    data.items.add(new File([await canvas.convertToBlob()], 'art.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByText('No room in this browser for 1 image')).toBeVisible();
  await expect(page.getByTestId('storage-full')).toContainText('The last files could not be stored');
});

test('a canvas that fails to draw can be undone, and the change is still saved', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await addText(page, 'Good');
  await page.evaluate(() => {
    (window as unknown as Win).cbpmRenderer.update = () => {
      throw new Error('A failure made on purpose');
    };
  });
  await addText(page, 'Bad');
  const failure = page.getByTestId('error-canvas');
  await expect(failure).toContainText('This part stopped working');
  // The rest of the editor works, and autosave was not cut short.
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');

  // The report has the error and no words from the comic.
  await failure.getByText('Report details').click();
  const report = JSON.parse(await failure.locator('pre').innerText());
  expect(report).toMatchObject({
    area: 'canvas',
    error: { message: 'A failure made on purpose' },
    comic: { pages: 8, elements: 2 },
  });
  expect(JSON.stringify(report)).not.toContain('Bad');
  expect(report.recent.length).toBeGreaterThan(0);

  await failure.getByRole('button', { name: 'Undo the last change' }).click();
  await expect(failure).toBeHidden();
  await settle(page);
  const texts = await page.evaluate(() => JSON.stringify((window as unknown as Win).cbpmStore.project));
  expect(texts).toContain('Good');
  expect(texts).not.toContain('Bad');
});

test('a failure in the background offers its details once', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await createComic(page);
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) {
      setTimeout(() => {
        throw new Error('A failure made on purpose');
      });
    }
  });
  await expect(page.getByText('Something went wrong')).toHaveCount(1);
  await page.getByRole('button', { name: 'Copy details' }).click();
  await expect(page.getByText('Details copied')).toBeVisible();
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied).toMatchObject({ area: 'background', error: { message: 'A failure made on purpose' } });
});

test('parts and dialogs fail on their own', async ({ page }) => {
  await page.goto('/?gallery');
  await page.getByRole('button', { name: 'Break it' }).first().click();
  const demo = page.getByTestId('error-demo-light');
  await expect(demo).toBeVisible();
  await demo.getByRole('button', { name: 'Fix it' }).click();
  await expect(demo).toBeHidden();

  await page.getByRole('button', { name: 'Open modal' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New comic' });
  await dialog.getByRole('button', { name: 'Break this dialog' }).click();
  await expect(dialog).toContainText('This part stopped working');
  await dialog.getByTestId('error-dialog').getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('images of a deleted comic are removed from storage', async ({ page }) => {
  const images = () =>
    page.evaluate(async () => {
      const path = '/src/services/storage/index.ts';
      const { getDatabase } = (await import(path)) as typeof import('@services/storage');
      return getDatabase().assets.count();
    });
  await createComic(page, { name: 'Short-lived' });
  await settle(page);
  await page.evaluate(async () => {
    const w = window as unknown as Win;
    const canvas = document.createElement('canvas');
    canvas.getContext('2d')!.fillRect(0, 0, 40, 30);
    await w.cbpm.addAsset!({ image: canvas.toDataURL(), name: 'art' });
    // As if it had been added yesterday: new files are left alone for an hour.
    const path = '/src/services/storage/index.ts';
    const { getDatabase } = (await import(path)) as typeof import('@services/storage');
    await getDatabase().assets.toCollection().modify({ createdAt: '2020-01-01T00:00:00.000Z' });
  });
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  expect(await images()).toBe(1);

  // Still in use: a visit to the home screen keeps it.
  await page.goto('/#/');
  await page.waitForTimeout(3500);
  expect(await images()).toBe(1);

  await page.getByRole('button', { name: 'More actions for Short-lived' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Deleted “Short-lived”')).toBeVisible();
  expect(await images()).toBe(1);
  await expect.poll(images, { timeout: 15_000 }).toBe(0);
});
