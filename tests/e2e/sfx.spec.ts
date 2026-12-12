import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { elements, settle, toScreen, type Layer } from './canvas-helpers';

type SfxLayer = Layer & {
  type: string;
  text: string;
  fontFamily: string;
  warp: { kind: string; amount: number };
  outlines: { color: string; width: number }[];
  extrude: { depth: number } | null;
};

const sfx = async (page: Page) => ((await elements(page)) as SfxLayer[]).find((e) => e.type === 'sfx');

test('drop SFX lettering, change its words, warp it and stack outlines', async ({ page }) => {
  await createComic(page);
  await settle(page);

  // The SFX tool drops a word where you click.
  await page.keyboard.press('x');
  const at = await toScreen(page, 80, 100);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await sfx(page))?.text).toBe('BOOM!');
  const placed = (await sfx(page))!;
  expect(placed.x + placed.width / 2).toBeCloseTo(80, 0);
  expect(placed.width).toBeGreaterThan(placed.height);

  // Edit it in the inspector.
  const text = page.getByRole('textbox', { name: 'SFX text' });
  await text.fill('KRAKOOM');
  await expect.poll(async () => (await sfx(page))!.text).toBe('KRAKOOM');
  await page.getByLabel('Warp', { exact: true }).selectOption('arc');
  await expect.poll(async () => (await sfx(page))!.warp.kind).toBe('arc');
  await page.getByRole('button', { name: 'Add outline' }).click();
  await expect.poll(async () => (await sfx(page))!.outlines.length).toBe(2);
  await page.getByRole('switch', { name: 'Extrude' }).check({ force: true });
  await expect.poll(async () => (await sfx(page))!.extrude?.depth).toBe(2);

  // Undo steps back through the edits.
  await page.getByRole('button', { name: 'Undo edit sfx' }).click();
  await expect.poll(async () => (await sfx(page))!.extrude).toBeNull();
});

test('SFX lettering can use the horror fonts', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await page.keyboard.press('x');
  const at = await toScreen(page, 80, 100);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await sfx(page))?.text).toBe('BOOM!');

  // Pick Creepster in the SFX font picker, then Butcherman.
  await page.getByRole('button', { name: /^Font / }).click();
  await page.getByRole('textbox', { name: 'Search fonts' }).fill('creepster');
  await page.getByRole('option', { name: /Creepster/ }).click();
  await expect.poll(async () => (await sfx(page))!.fontFamily).toBe('Creepster');

  await page.getByRole('button', { name: /^Font / }).click();
  await page.getByRole('textbox', { name: 'Search fonts' }).fill('butcher');
  await page.getByRole('option', { name: /Butcherman/ }).click();
  await expect.poll(async () => (await sfx(page))!.fontFamily).toBe('Butcherman');

  // Searching for a mood lists the fonts that suit it.
  await page.getByRole('button', { name: /^Font / }).click();
  await page.getByRole('textbox', { name: 'Search fonts' }).fill('horror');
  await expect(page.getByRole('listbox', { name: 'Fonts' }).getByRole('option')).toHaveCount(24);
  await page.getByRole('option', { name: /Lacquer/ }).click();
  await expect.poll(async () => (await sfx(page))!.fontFamily).toBe('Lacquer');
});
