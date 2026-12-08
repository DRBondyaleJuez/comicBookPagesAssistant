import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { createComic, expect, test } from './fixtures';
import { settle } from './canvas-helpers';

/** Files written into the test folder (the origin-private file system stands in for a real folder). */
const writtenFiles = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('export-e2e');
    const out: { path: string; type: string; size: number }[] = [];
    const walk = async (d: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, h] of (
        d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
      ).entries()) {
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
        else {
          const f = await (h as FileSystemFileHandle).getFile();
          out.push({ path: prefix + name, type: f.type, size: f.size });
        }
      }
    };
    await walk(dir, '');
    return out.sort((a, b) => a.path.localeCompare(b.path));
  });

test('export a chapter as PNG files into a folder, then the comic as a ZIP', async ({ page }) => {
  await page.addInitScript(() => {
    (
      window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
    ).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('export-e2e', { create: true });
  });
  await createComic(page, { chapters: 2, pages: 2 });
  await settle(page);

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await expect(dialog.getByRole('button', { name: 'Export 4 pages' })).toBeVisible();

  // Only the first chapter, at screen resolution, in a folder per chapter.
  await dialog.getByLabel('Export', { exact: true }).selectOption('chapters');
  await dialog.getByText(/^2\. Chapter 2/).click();
  await expect(dialog.getByRole('switch', { name: /^2\. / })).not.toBeChecked();
  await dialog.getByLabel('Resolution').selectOption('72');
  await dialog.getByRole('switch', { name: 'A folder per chapter' }).check({ force: true });
  await expect(dialog.getByRole('list', { name: 'File names' })).toContainText(
    '01 Chapter 1/Test comic_001.png',
  );

  await dialog.getByRole('button', { name: 'Choose folder…' }).click();
  await expect(dialog.getByText('export-e2e')).toBeVisible();
  await dialog.getByRole('button', { name: 'Export 2 pages' }).click();
  await expect(dialog.getByRole('status')).toContainText('Exported 2 files');
  const files = await writtenFiles(page);
  expect(files.map((f) => f.path)).toEqual([
    '01 Chapter 1/Test comic_001.png',
    '01 Chapter 1/Test comic_002.png',
  ]);
  expect(files.every((f) => f.type === 'image/png' && f.size > 0)).toBe(true);

  // Save the settings as a preset; it is kept in the document.
  await dialog.getByRole('button', { name: 'Export again' }).click();
  await dialog.getByLabel('New preset name').fill('Proof');
  await dialog.getByRole('button', { name: 'Save preset' }).click();
  await expect(dialog.getByLabel('Preset', { exact: true })).toHaveValue(/^exp_/);

  // The whole comic as one ZIP download, as JPG.
  await dialog.getByLabel('Export', { exact: true }).selectOption('project');
  await dialog.getByRole('tab', { name: 'JPG' }).click();
  await dialog.getByRole('tab', { name: 'ZIP download' }).click();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export 4 pages' }).click();
  const zipFile = await download;
  expect(zipFile.suggestedFilename()).toBe('Test comic.zip');
  const zip = await JSZip.loadAsync(await readFile((await zipFile.path())!));
  expect(Object.keys(zip.files).filter((n) => !zip.files[n]!.dir)).toEqual([
    '01 Chapter 1/Test comic_001.jpg',
    '01 Chapter 1/Test comic_002.jpg',
    '02 Chapter 2/Test comic_003.jpg',
    '02 Chapter 2/Test comic_004.jpg',
  ]);
  await expect(dialog.getByRole('status')).toContainText('Exported 4 files');
});
