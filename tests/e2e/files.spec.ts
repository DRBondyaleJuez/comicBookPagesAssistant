import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';

type Win = {
  cbpmStore: {
    project: {
      id: string;
      chapters: { pageIds: string[] }[];
      pages: Record<string, { title: string }>;
      assets: Record<string, { name: string }>;
    };
    dispatch(c: { type: string; payload: unknown }): unknown;
  };
};

const summary = (page: Page) =>
  page.evaluate(() => {
    const p = (window as unknown as Win).cbpmStore.project;
    return {
      id: p.id,
      chapters: p.chapters.map((c) => c.pageIds.length),
      titles: p.chapters.flatMap((c) => c.pageIds.map((id) => p.pages[id]!.title)),
      assets: Object.keys(p.assets).length,
    };
  });

test('save a comic as .cbpm, open it from the home screen and import its pages', async ({ page }) => {
  await createComic(page, { chapters: 2, pages: 2 });

  // An image in the library and a page title, to check they travel with the file.
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(40, 30);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#c33';
    g.fillRect(0, 0, 40, 30);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
  });
  await page.getByRole('button', { name: 'Asset library' }).click();
  const drawer = page.getByRole('complementary', { name: 'Asset library' });
  await drawer
    .getByLabel('Image files')
    .setInputFiles({ name: 'Red.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(drawer.getByRole('listitem', { name: 'Red' })).toBeVisible();
  await page.evaluate(() => {
    const s = (window as unknown as Win).cbpmStore;
    s.dispatch({
      type: 'page.setTitle',
      payload: { pageId: s.project.chapters[1]!.pageIds[0], title: 'Rooftop' },
    });
  });
  const original = await summary(page);

  // File > Save a copy opens Export on its .cbpm tab.
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save a copy as .cbpm…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await expect(dialog.getByRole('tab', { name: '.cbpm' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByLabel('Preset')).toBeHidden();
  await dialog.getByRole('tab', { name: 'Download' }).click();
  await expect(dialog.getByRole('list', { name: 'File names' })).toContainText('Test comic.cbpm');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export 4 pages' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Test comic.cbpm');
  const path = await file.path();
  await expect(dialog.getByRole('status')).toContainText('Exported 4 pages');
  await dialog.getByRole('button', { name: 'Done' }).click();

  // Home > Open file… adds it as a project of its own.
  await page.getByRole('button', { name: 'All comics' }).click();
  let chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file…' }).click();
  await (await chooser).setFiles(path);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect.poll(async () => (await summary(page)).id).not.toBe(original.id);
  const opened = await summary(page);
  expect(opened).toEqual({ ...original, id: opened.id });

  // File > Import pages: chapter 2 of the file, at the start of chapter 1.
  await page.getByRole('button', { name: 'File', exact: true }).click();
  chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Import pages from a file…' }).click();
  await (await chooser).setFiles(path);
  const imp = page.getByRole('dialog', { name: 'Import pages' });
  await expect(imp).toContainText('From Test comic · 4 pages');
  await imp.getByText(/^1\. Chapter 1/).click();
  await imp.getByRole('tab', { name: 'Into a chapter' }).click();
  await imp.getByLabel('Position').selectOption('start');
  await imp.getByRole('button', { name: 'Import 2 pages' }).click();
  await expect(page.getByText('Imported 2 pages')).toBeVisible();
  const merged = await summary(page);
  expect(merged.chapters).toEqual([4, 2]);
  expect(merged.titles.slice(0, 4)).toEqual(['Rooftop', '', '', '']);
  // The image is already in this comic, so it is not added twice.
  expect(merged.assets).toBe(1);

  await page.getByRole('button', { name: 'Undo import pages from file' }).click();
  expect((await summary(page)).chapters).toEqual([2, 2]);
});

test('a file that is not a .cbpm says so', async ({ page }) => {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file…' }).click();
  await (
    await chooser
  ).setFiles({ name: 'broken.cbpm', mimeType: 'application/octet-stream', buffer: Buffer.from('nope') });
  await expect(page.getByText('broken.cbpm: This is not a .cbpm file.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your comics' })).toBeVisible();
});
