import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { settle, stage, toScreen, type Win } from './canvas-helpers';

type Fill = { type: string; image?: { assetId: string; offsetX: number; offsetY: number; scale: number } };
type ImageWin = Win & {
  cbpmStore: Win['cbpmStore'] & {
    project: {
      assets: Record<string, { name: string }>;
      settings: { width: number; height: number; padding: { top: number; left: number; right: number } };
      pages: Record<string, { background: Fill; layout: { panels: { id: string; fill: Fill }[] } }>;
    };
  };
};

const pageData = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as ImageWin;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!;
  });
const panelFills = async (page: Page) => (await pageData(page)).layout.panels.map((p) => p.fill);
const settings = (page: Page) =>
  page.evaluate(() => (window as unknown as ImageWin).cbpmStore.project.settings);

async function testImage(page: Page, width: number, height: number) {
  return page.evaluate(
    async ({ width, height }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#3a6ea5';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(width * 0.1, height * 0.1, width * 0.3, height * 0.3);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    },
    { width, height },
  );
}

/** Drags an image over the canvas and drops it at page mm (x, y): a library asset or a file from the OS. */
async function dropAt(
  page: Page,
  x: number,
  y: number,
  what: { asset: string } | { file: string },
  keys: { shiftKey?: boolean; ctrlKey?: boolean } = {},
) {
  const p = await toScreen(page, x, y);
  return page.evaluate(
    ({ p, what, keys }) => {
      const dt = new DataTransfer();
      if ('asset' in what) dt.setData('application/x-cbpm-asset', what.asset);
      else {
        const bytes = Uint8Array.from(atob(what.file), (c) => c.charCodeAt(0));
        dt.items.add(new File([bytes], 'Dropped.png', { type: 'image/png' }));
      }
      const el = document.querySelector('[aria-label="Page canvas"]')!;
      const init = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, ...keys };
      el.dispatchEvent(new DragEvent('dragover', init));
      const target = (window as unknown as { cbpmEditor: { dropTarget: { kind: string } | null } }).cbpmEditor
        .dropTarget;
      el.dispatchEvent(new DragEvent('drop', init));
      return target?.kind ?? null;
    },
    { p, what, keys },
  );
}

test('fill panels and the background with images; crop, swap and remove them', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const s = await settings(page);

  // Import one image into the library.
  await page.getByRole('button', { name: 'Asset library' }).click();
  await page
    .getByRole('complementary', { name: 'Asset library' })
    .getByLabel('Image files')
    .setInputFiles({
      name: 'Art.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await testImage(page, 1200, 800), 'base64'),
    });
  await expect(page.getByRole('listitem', { name: 'Art' })).toBeVisible();
  const assetId = await page.evaluate(
    () => Object.keys((window as unknown as ImageWin).cbpmStore.project.assets)[0]!,
  );
  await page.getByRole('button', { name: 'Close asset library' }).click();

  // Split the page into two panels.
  await page.evaluate((s) => {
    const w = window as unknown as ImageWin;
    w.cbpmStore.dispatch({
      type: 'layout.split',
      payload: {
        pageId: w.cbpmEditor.currentPageId,
        through: { x: s.width / 2, y: s.height / 2 },
        direction: { x: 1, y: 0 },
      },
    });
  }, s);
  const top = { x: s.width / 2, y: s.height * 0.3 };
  const bottom = { x: s.width / 2, y: s.height * 0.7 };

  // Dropping a library image on a panel fills it, cover-fit and centered.
  expect(await dropAt(page, top.x, top.y, { asset: assetId })).toBe('panel');
  await expect.poll(async () => (await panelFills(page)).filter((f) => f.type === 'image').length).toBe(1);
  const filled = (await panelFills(page)).find((f) => f.type === 'image')!;
  expect(filled.image).toMatchObject({ assetId, offsetX: 0, offsetY: 0, scale: 1 });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(page.getByText(/\d+ DPI/).first()).toBeVisible();

  // Double-click to crop: dragging moves the image, Esc keeps it as one undo step.
  const at = await toScreen(page, top.x, top.y);
  await page.mouse.dblclick(at.x, at.y);
  await expect(page.getByRole('toolbar', { name: 'Crop image' })).toBeVisible();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 20, at.y, { steps: 3 });
  await page.mouse.move(at.x + 40, at.y, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('toolbar', { name: 'Crop image' })).toBeHidden();
  const cropped = (await panelFills(page)).find((f) => f.type === 'image')!.image!;
  expect(cropped.offsetX).toBeGreaterThan(0);
  expect(
    await page.evaluate(() => (window as unknown as ImageWin).cbpmStore.history.entries.at(-1)?.label),
  ).toBe('Crop image');

  // Enter crops the selected panel; Fit shows the whole image.
  await stage(page).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('toolbar', { name: 'Crop image' }).getByRole('button', { name: 'Fit' }).click();
  await page.getByRole('toolbar', { name: 'Crop image' }).getByRole('button', { name: 'Done' }).click();
  expect((await panelFills(page)).find((f) => f.type === 'image')!.image!.scale).toBeLessThan(1);

  // Alt-drag the filled panel onto the empty one to swap their images.
  const before = (await panelFills(page)).map((f) => f.type);
  const b = await toScreen(page, bottom.x, bottom.y);
  await page.keyboard.down('Alt');
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move((at.x + b.x) / 2, (at.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(async () => (await panelFills(page)).map((f) => f.type)).toEqual([...before].reverse());

  // A file Ctrl-dropped from the OS onto the margin becomes the page background.
  expect(
    await dropAt(
      page,
      s.width / 2,
      s.padding.top / 3,
      { file: await testImage(page, 600, 900) },
      { ctrlKey: true },
    ),
  ).toBe('background');
  await expect.poll(async () => (await pageData(page)).background.type).toBe('image');
  expect(
    await page.evaluate(() => Object.keys((window as unknown as ImageWin).cbpmStore.project.assets).length),
  ).toBe(2);

  // Remove the panel image from the inspector.
  await page.mouse.click(b.x, b.y);
  await inspector.getByRole('button', { name: 'Remove image' }).click();
  await expect.poll(async () => (await panelFills(page)).every((f) => f.type !== 'image')).toBe(true);
});

type FloatWin = ImageWin & {
  cbpmStore: {
    project: {
      pages: Record<
        string,
        {
          elements: {
            id: string;
            type: string;
            width: number;
            height: number;
            lockAspect: boolean;
            mask: { line: number; side: string } | null;
            image: { blendMode: string; flipX: boolean };
          }[];
        }
      >;
    };
  };
};

const floating = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as FloatWin;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.elements;
  });

test('floating images: place, style and break out of a panel', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const s = await settings(page);
  await page.evaluate((s) => {
    const w = window as unknown as ImageWin;
    w.cbpmStore.dispatch({
      type: 'layout.split',
      payload: {
        pageId: w.cbpmEditor.currentPageId,
        through: { x: s.width / 2, y: s.height / 2 },
        direction: { x: 1, y: 0 },
      },
    });
  }, s);

  // A file dropped on the gutter becomes a floating image, at most half the page each way.
  const file = await testImage(page, 900, 1200);
  expect(await dropAt(page, s.width / 2, s.height / 2, { file })).toBe('float');
  await expect.poll(async () => (await floating(page)).length).toBe(1);
  const [img] = await floating(page);
  expect(img!.type).toBe('image');
  expect(img!.width).toBeLessThanOrEqual(s.width / 2 + 1e-6);
  expect(img!.height).toBeLessThanOrEqual(s.height / 2 + 1e-6);
  expect(img!.lockAspect).toBe(true);
  expect(await panelFills(page)).toEqual([{ type: 'none' }, { type: 'none' }]);

  // Style it from the inspector: aspect lock, blend mode and flip.
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector.getByRole('button', { name: 'Unlock aspect ratio' }).click();
  await expect.poll(async () => (await floating(page))[0]!.lockAspect).toBe(false);
  await inspector.getByLabel('Blend mode').selectOption('multiply');
  await inspector.getByRole('button', { name: 'Flip horizontally' }).click();
  await expect
    .poll(async () => (await floating(page))[0]!.image)
    .toMatchObject({
      blendMode: 'multiply',
      flipX: true,
    });

  // Break it out of a panel: the panel gets the image and the floating copy a mask.
  await inspector.getByRole('button', { name: 'Break out of panel' }).click();
  await expect.poll(async () => (await panelFills(page)).filter((f) => f.type === 'image').length).toBe(1);
  expect((await floating(page))[0]!.mask).toMatchObject({ side: 'above' });
  await expect(inspector.getByRole('button', { name: 'Remove mask' })).toBeVisible();
  await inspector.getByLabel('Visible outside the panel').selectOption('below');
  await expect.poll(async () => (await floating(page))[0]!.mask?.side).toBe('below');

  // Undo takes back the side change, then the whole break-out in one step.
  await stage(page).focus();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await floating(page))[0]!.mask).toBeNull();
  expect((await panelFills(page)).every((f) => f.type === 'none')).toBe(true);

  // Shift-drop over a panel floats the image instead of filling the panel.
  const assetId = await page.evaluate(
    () => Object.keys((window as unknown as ImageWin).cbpmStore.project.assets)[0]!,
  );
  expect(await dropAt(page, s.width / 2, s.height * 0.75, { asset: assetId }, { shiftKey: true })).toBe(
    'float',
  );
  await expect.poll(async () => (await floating(page)).length).toBe(2);
  expect((await panelFills(page)).every((f) => f.type === 'none')).toBe(true);
});
