import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { elements, settle, toScreen, type Layer } from './canvas-helpers';

type TextLayer = Layer & {
  text: string;
  autoFit: string;
  styleId?: string;
  style: { fontFamily: string; fontSize: number; orientation: string; outline: { width: number } };
};

const texts = async (page: Page) =>
  ((await elements(page)) as TextLayer[]).filter((e) => (e as { type?: string }).type === 'text');

async function click(page: Page, x: number, y: number, count = 1) {
  const p = await toScreen(page, x, y);
  await page.mouse.click(p.x, p.y, { clickCount: count });
}

test('type text on the canvas, edit it in place and style it', async ({ page }) => {
  await createComic(page);
  await settle(page);

  // T, click and type: the text is added when typing ends, linked to "Dialogue".
  await page.keyboard.press('t');
  await click(page, 80, 60);
  const editor = page.getByRole('textbox', { name: 'Text' });
  await expect(editor).toBeFocused();
  await page.keyboard.type('Hello there');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await texts(page)).length).toBe(1);
  const first = (await texts(page))[0]!;
  // All caps is a display style: the typed text is kept as typed.
  expect(first.text).toBe('Hello there');
  expect(first.autoFit).toBe('autoWidth');
  expect(first.styleId).toBe('tst_dialogue');
  expect(first.width).toBeGreaterThan(5);

  // Double-click edits it in place; a second line grows the box.
  await settle(page);
  const center = first;
  await click(page, center.x + center.width / 2, center.y + center.height / 2, 2);
  await expect(editor).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second line');
  await page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await texts(page))[0]!.text).toBe('Hello there\nSecond line');
  expect((await texts(page))[0]!.height).toBeGreaterThan(first.height * 1.5);

  // The font picker previews fonts and restyles the text (detaching it from "Dialogue").
  await page.getByRole('button', { name: /^Font / }).click();
  await page.getByRole('textbox', { name: 'Search fonts' }).fill('bang');
  await page.getByRole('option', { name: /Bangers/ }).click();
  await expect.poll(async () => (await texts(page))[0]!.style.fontFamily).toBe('Bangers');
  expect((await texts(page))[0]!.styleId).toBeUndefined();

  // Vertical text and an outline from the inspector.
  await page.getByLabel('Direction').selectOption('vertical');
  await expect.poll(async () => (await texts(page))[0]!.style.orientation).toBe('vertical');
  await page.getByLabel('Outline', { exact: true }).fill('0.5');
  await page.getByLabel('Outline', { exact: true }).press('Enter');
  await expect.poll(async () => (await texts(page))[0]!.style.outline.width).toBeGreaterThan(0);

  // Save the look as a new style; it links the text.
  await page.getByRole('button', { name: 'Save as new style' }).click();
  await page.getByLabel('Style name').fill('Shout');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByLabel('Text style', { exact: true })).toHaveValue(/^tst_/);

  // Emptying a text deletes it.
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await texts(page)).length).toBe(0);
});

test('drag a fixed text box and cancel an empty new text', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await page.keyboard.press('t');
  // An empty new text is never added.
  await click(page, 40, 40);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await texts(page)).length).toBe(0);

  await page.keyboard.press('t');
  const a = await toScreen(page, 30, 100);
  const b = await toScreen(page, 90, 130);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.type('A fixed box of text that wraps');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await texts(page)).length).toBe(1);
  const box = (await texts(page))[0]!;
  expect(box.autoFit).toBe('none');
  expect(box.width).toBeCloseTo(60, 0);
});

test('upload a font and use it', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await page.keyboard.press('t');
  await click(page, 60, 60);
  await page.keyboard.type('Custom');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await texts(page)).length).toBe(1);

  await page.getByRole('button', { name: /^Font / }).click();
  await page.getByRole('button', { name: 'Manage fonts…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Fonts' });
  await dialog
    .getByLabel('Font files')
    .setInputFiles('node_modules/@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2');
  const family = dialog.getByLabel(/Family name for/);
  await expect(family).toHaveValue(/patrick hand/i);
  await family.fill('Inkwell Hand');
  await dialog.getByRole('button', { name: 'Add font' }).click();
  await expect(dialog.getByText('Inkwell Hand')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /^Font / }).click();
  await page.getByRole('option', { name: /Inkwell Hand/ }).click();
  await expect.poll(async () => (await texts(page))[0]!.style.fontFamily).toBe('Inkwell Hand');
  // The uploaded face is registered with the browser.
  await expect.poll(() => page.evaluate(() => document.fonts.check('400 16px "Inkwell Hand"'))).toBe(true);
});
