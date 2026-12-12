import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { settle } from './canvas-helpers';

type Rendered = { width: number; height: number; type: string; bytes: number; change: number };
type RenderWin = {
  cbpmRender: (pageId: string, options: Record<string, unknown>) => Promise<Rendered>;
  cbpmEditor: { currentPageId: string };
  cbpmStore: {
    project: { chapters: { id: string }[]; settings: { width: number; height: number; bleed: number } };
    dispatch: (c: unknown) => unknown;
  };
};

const render = (page: Page, options: Record<string, unknown>) =>
  page.evaluate(async (o) => {
    const w = window as unknown as RenderWin;
    return w.cbpmRender(w.cbpmEditor.currentPageId, o);
  }, options);

test('renders pages off-screen at a DPI, the same every time, and draws raster thumbnails', async ({
  page,
}) => {
  await createComic(page, { chapters: 1, pages: 2 });
  await settle(page);

  // Some lettering, a balloon of each kind and an SFX.
  await page.evaluate(() => {
    const w = window as unknown as RenderWin;
    w.cbpmStore.dispatch({
      type: 'script.import',
      payload: {
        chapterId: w.cbpmStore.project.chapters[0]!.id,
        startPageId: w.cbpmEditor.currentPageId,
        script:
          'PAGE 1\nPANEL 1\nCAPTION: Meanwhile…\nMAYA: Hello!\nPANEL 2\nSFX: KRAK\nLEO (SHOUT): Look out!',
      },
    });
  });
  const settings = await page.evaluate(() => (window as unknown as RenderWin).cbpmStore.project.settings);
  const px = (mm: number, dpi: number) => Math.round(mm * (dpi / 25.4));

  // Same document, same picture (give or take the GPU's rounding).
  const first = await render(page, { dpi: 150, format: 'png' });
  const again = await render(page, { dpi: 150, format: 'png' });
  expect(first.type).toBe('image/png');
  expect([first.width, first.height]).toEqual([px(settings.width, 150), px(settings.height, 150)]);
  expect(again.change).toBeLessThanOrEqual(2);

  // Bleed, JPEG, and a tiled render of the same size.
  const bleed = await render(page, { dpi: 100, format: 'jpeg', includeBleed: true, quality: 0.8 });
  expect(bleed.type).toBe('image/jpeg');
  expect(bleed.width).toBe(px(settings.width + 2 * settings.bleed, 100));
  const tiled = await render(page, { dpi: 150, format: 'png', tileSize: 512 });
  expect([tiled.width, tiled.height]).toEqual([first.width, first.height]);

  // Too big for a canvas: a clear error with the highest DPI that fits.
  const error = await page.evaluate(async () => {
    const w = window as unknown as RenderWin;
    try {
      await w.cbpmRender(w.cbpmEditor.currentPageId, { dpi: 20000 });
      return '';
    } catch (err) {
      return (err as Error).message;
    }
  });
  expect(error).toMatch(/the most for this page is \d+ DPI/);

  // The sorter shows a raster thumbnail, redrawn after a change.
  const thumb = page.getByRole('tree', { name: 'Page list' }).locator('img.raster').first();
  await expect(thumb).toBeVisible();
  const before = await thumb.getAttribute('src');
  await page.evaluate(() => {
    const w = window as unknown as RenderWin;
    w.cbpmStore.dispatch({
      type: 'page.setBackground',
      payload: { pageId: w.cbpmEditor.currentPageId, background: { type: 'color', color: '#ffe9c2' } },
    });
  });
  await expect.poll(() => thumb.getAttribute('src')).not.toBe(before);
  // Compared with the last render of this size, which had the old background.
  const changed = await render(page, { dpi: 150, format: 'png' });
  expect(changed.change).toBeGreaterThan(20);
});
