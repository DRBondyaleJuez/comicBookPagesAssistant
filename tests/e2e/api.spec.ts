import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Api } from '../../src/core/api';
import { settle, type Win } from './canvas-helpers';
import { createComic, expect, test } from './fixtures';

type ApiWin = Win & { cbpm: Api };

/** Calls a method of window.cbpm. */
const call = <T>(page: Page, method: string, input?: unknown) =>
  page.evaluate(
    ([m, i]) => (window as unknown as ApiWin).cbpm.call(m as string, i),
    [method, input],
  ) as Promise<T>;

const currentPage = (page: Page) =>
  page.evaluate(() => (window as unknown as ApiWin).cbpmEditor.currentPageId);

test('window.cbpm creates, opens and edits a comic', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your comics' })).toBeVisible();
  const outline = await call<{ id: string; name: string }>(page, 'createProject', {
    name: 'Scripted',
    preset: 'manga-tankobon',
    pagesPerChapter: 2,
  });
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  const list = await call<{ name: string }[]>(page, 'listProjects');
  expect(list).toMatchObject([{ name: 'Scripted', pages: 2 }]);
  expect((await call<{ id: string }>(page, 'openProject', { projectId: outline.id })).id).toBe(outline.id);

  const pageId = await currentPage(page);
  await call(page, 'applyTemplate', { pageIds: [pageId], template: 'grid-2x2' });
  await page.getByRole('tab', { name: 'History' }).click();
  const row = page.getByRole('button', { name: /Apply layout template/ });
  await expect(row).toHaveAttribute('title', /Automation API/);
  await page.getByRole('button', { name: /^Undo/ }).first().click();
  const { panels } = await call<{ panels: unknown[] }>(page, 'describeLayout', { pageId });
  expect(panels).toHaveLength(1);
});

test('places an image, draws a preview and exports', async ({ page }) => {
  await createComic(page, { chapters: 1, pages: 2 });
  await settle(page);
  const pageId = await currentPage(page);
  const red = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 40, 40);
    return c.toDataURL('image/png');
  });
  const { panels } = await call<{ panels: { id: string }[] }>(page, 'describeLayout', { pageId });
  await call(page, 'setPanelImage', { panelId: panels[0]!.id, image: red });
  await expect(call(page, 'addAsset', { image: 'C:\\art\\city.png' })).rejects.toThrow(/not file paths/);

  const shot = await call<{ dataUrl: string; width: number; height: number }>(page, 'renderPagePreview', {
    pageId,
    dpi: 72,
  });
  const middle = await page.evaluate(async ({ dataUrl, width, height }) => {
    const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    return {
      size: [bitmap.width, bitmap.height],
      pixel: [...ctx.getImageData(width / 2, height / 2, 1, 1).data],
    };
  }, shot);
  expect(middle).toEqual({ size: [shot.width, shot.height], pixel: [255, 0, 0, 255] });

  const { files } = await call<{ files: { path: string; dataUrl: string }[] }>(page, 'exportPages', {
    settings: { format: 'pdf', dpi: 72 },
    destination: 'data',
  });
  expect(files).toHaveLength(1);
  expect(files[0]!.path).toMatch(/\.pdf$/);
  expect(atob(files[0]!.dataUrl.split(',')[1]!).slice(0, 5)).toBe('%PDF-');

  const download = page.waitForEvent('download');
  await call(page, 'exportPages', { settings: { format: 'png', dpi: 72 } });
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.zip$/);
  expect((await readFile((await file.path())!)).subarray(0, 2).toString()).toBe('PK');
});

test('the console runs code, keeps its history and shows errors', async ({ page }) => {
  await createComic(page, { chapters: 1, pages: 1 });
  await settle(page);
  await page.keyboard.press('Control+Backquote');
  const input = page.getByLabel('Code to run');
  const output = page.getByRole('log', { name: 'Console output' });
  await expect(input).toBeFocused();

  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByRole('menuitem', { name: 'Add a page with art direction and dialogue' }).click();
  await expect(input).toHaveValue(/addBalloon/);
  await input.press('Enter');
  await expect(output).toContainText('"speaker": "LEO"');
  const pages = await page.evaluate(() =>
    Object.values((window as unknown as Win).cbpmStore.project.pages).map((p) => p.elements.length),
  );
  expect(pages).toEqual([0, 3]);

  await input.fill('const n = (await api.getProject()).chapters[0].pages.length');
  await input.press('Enter');
  await input.fill('`pages: ${n}`');
  await input.press('Enter');
  await expect(output).toContainText('pages: 2');
  await input.press('ArrowUp');
  await expect(input).toHaveValue('`pages: ${n}`');
  await input.press('ArrowUp');
  await expect(input).toHaveValue(/getProject/);

  await input.fill("await api.splitPanel({ panelId: 'x' })");
  await input.press('Enter');
  await expect(output).toContainText('invalid-input');

  const { violations } = await new AxeBuilder({ page }).include('section.console').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);

  await input.press('Escape');
  await expect(input).toBeHidden();
  // Reopened from the Help menu, with the output still there.
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await page.getByRole('menuitem', { name: /Automation console/ }).click();
  await expect(output).toContainText('pages: 2');
});
