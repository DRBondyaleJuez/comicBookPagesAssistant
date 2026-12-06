import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';

type AssetWin = {
  cbpmStore: { project: { assets: Record<string, { name: string; width: number; hasAlpha: boolean }> } };
};

const assets = (page: Page) =>
  page.evaluate(() => Object.values((window as unknown as AssetWin).cbpmStore.project.assets));

/** Draws a test image in the page and returns it as base64. */
function image(
  page: Page,
  width: number,
  height: number,
  type: 'image/png' | 'image/jpeg',
  transparent = false,
) {
  return page.evaluate(
    async ({ width, height, type, transparent }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d')!;
      if (!transparent) {
        ctx.fillStyle = '#3a6ea5';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.fillStyle = '#ff6a45';
      ctx.fillRect(width / 4, height / 4, width / 2, height / 2);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type })).arrayBuffer());
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    },
    { width, height, type, transparent },
  );
}

/** Sends files to the app as a drop or a paste. */
async function deliver(page: Page, how: 'drop' | 'paste', name: string, type: string, base64: string) {
  await page.evaluate(
    ({ how, name, type, base64 }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], name, { type }));
      const event =
        how === 'drop'
          ? new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })
          : new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      (how === 'drop' ? window : document.body).dispatchEvent(event);
    },
    { how, name, type, base64 },
  );
}

test('import, filter, downscale, rename and delete library images', async ({ page }) => {
  await createComic(page);
  await page.getByRole('button', { name: 'Asset library' }).click();
  const drawer = page.getByRole('complementary', { name: 'Asset library' });
  await expect(drawer.getByText(/Drop images anywhere/)).toBeVisible();

  // The file picker takes several images at once.
  await drawer.getByLabel('Image files').setInputFiles([
    {
      name: 'Sky.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(await image(page, 300, 200, 'image/jpeg'), 'base64'),
    },
    {
      name: 'Hero.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await image(page, 200, 200, 'image/png', true), 'base64'),
    },
  ]);
  await expect(drawer.getByRole('listitem', { name: 'Sky' })).toBeVisible();
  await expect(drawer.getByRole('listitem', { name: 'Hero' })).toBeVisible();
  await expect(drawer.getByRole('listitem', { name: 'Sky' })).toContainText('300 × 200 px');
  expect((await assets(page)).find((a) => a.name === 'Hero')?.hasAlpha).toBe(true);
  expect((await assets(page)).find((a) => a.name === 'Sky')?.hasAlpha).toBe(false);

  await drawer.getByRole('button', { name: 'Transparent', exact: true }).click();
  await expect(drawer.getByRole('listitem')).toHaveCount(1);
  await drawer.getByRole('button', { name: 'All', exact: true }).click();

  // A dropped scan far bigger than the page needs gets a downscale offer.
  await deliver(page, 'drop', 'Scan.jpg', 'image/jpeg', await image(page, 5000, 7500, 'image/jpeg'));
  const scan = drawer.getByRole('listitem', { name: 'Scan' });
  await expect(scan.getByText('Oversized')).toBeVisible();
  await page.getByRole('button', { name: /^Downscale to \d+ × \d+ px/ }).click();
  await expect(scan.getByText('Oversized')).toBeHidden();
  const width = (await assets(page)).find((a) => a.name === 'Scan')!.width;
  expect(width).toBeLessThan(5000);
  expect(width).toBeGreaterThan(1500);

  // Pasting an image imports it too, and the same bytes are never added twice.
  const pasted = await image(page, 120, 80, 'image/png');
  await deliver(page, 'paste', 'image.png', 'image/png', pasted);
  await expect.poll(async () => (await assets(page)).length).toBe(4);
  await deliver(page, 'paste', 'image.png', 'image/png', pasted);
  await expect(page.getByText('Already in the library')).toBeVisible();
  expect((await assets(page)).length).toBe(4);

  // Rename and delete through the card menu; delete can be undone.
  await drawer.getByRole('button', { name: 'Actions for Sky' }).click();
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename image' });
  await rename.getByLabel('Name').fill('Sunset');
  await rename.getByRole('button', { name: 'Rename' }).click();
  await expect(drawer.getByRole('listitem', { name: 'Sunset' })).toBeVisible();

  await drawer.getByRole('button', { name: 'Actions for Sunset' }).click();
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await page.getByRole('dialog', { name: 'Delete image?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(drawer.getByRole('listitem', { name: 'Sunset' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(drawer.getByRole('listitem', { name: 'Sunset' })).toBeVisible();

  // Nothing is placed yet, so every image counts as unused.
  await drawer.getByRole('button', { name: 'Remove unused assets' }).click();
  await page
    .getByRole('dialog', { name: 'Delete 4 images?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect.poll(async () => (await assets(page)).length).toBe(0);
});
