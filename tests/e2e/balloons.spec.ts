import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { elements, settle, toScreen, type Layer } from './canvas-helpers';

type BalloonLayer = Layer & {
  type: string;
  kind: string;
  text: string;
  autoSize: boolean;
  tails: { tip: { x: number; y: number }; bend: number }[];
  link: { to: string } | null;
};

const balloons = async (page: Page) =>
  ((await elements(page)) as BalloonLayer[]).filter((e) => e.type === 'balloon');

async function click(page: Page, x: number, y: number) {
  const p = await toScreen(page, x, y);
  await page.mouse.click(p.x, p.y);
}

test('add a balloon that fits its text, point its tail and restyle it', async ({ page }) => {
  await createComic(page);
  await settle(page);

  // Pick the thought kind from the balloon tool's menu, click and type.
  await page.getByRole('button', { name: /^Balloons/ }).click();
  await page.getByRole('menuitem', { name: 'Thought' }).click();
  await click(page, 60, 60);
  const editor = page.getByRole('textbox', { name: 'Balloon text' });
  await expect(editor).toBeFocused();
  await page.keyboard.type('I wonder what is going on over there');
  // The body grows around the text as you type.
  await expect.poll(async () => (await balloons(page))[0]?.text).toBe('I wonder what is going on over there');
  await page.keyboard.press('Escape');
  const added = (await balloons(page))[0]!;
  expect(added.kind).toBe('thought');
  expect(added.autoSize).toBe(true);
  expect(added.width).toBeGreaterThan(20);
  expect(added.x + added.width / 2).toBeCloseTo(60, 0);

  // Drag the tail tip to point at someone.
  await settle(page);
  const tip = added.tails[0]!.tip;
  const from = await toScreen(page, tip.x, tip.y);
  const to = await toScreen(page, tip.x + 20, tip.y + 15);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await balloons(page))[0]!.tails[0]!.tip.x).toBeCloseTo(tip.x + 20, 0);
  // One undo step puts it back.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await balloons(page))[0]!.tails[0]!.tip.x).toBeCloseTo(tip.x, 3);

  // Change its kind in the inspector and add a second tail.
  await page.getByLabel('Kind', { exact: true }).selectOption('shout');
  await expect.poll(async () => (await balloons(page))[0]!.kind).toBe('shout');
  await page.getByRole('button', { name: 'Add tail' }).click();
  await expect.poll(async () => (await balloons(page))[0]!.tails.length).toBe(2);

  // Resizing by hand fixes its size; the tail stays on the speaker.
  await page.getByLabel('W', { exact: true }).fill('3');
  await page.getByLabel('W', { exact: true }).press('Enter');
  await expect.poll(async () => (await balloons(page))[0]!.autoSize).toBe(false);
  expect((await balloons(page))[0]!.tails[0]!.tip).toEqual(tip);
});

test('link two balloons with a bridge', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await page.keyboard.press('b');
  await click(page, 40, 50);
  await page.keyboard.type('First');
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await click(page, 100, 60);
  await page.keyboard.type('And then');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await balloons(page)).length).toBe(2);
  const [first, second] = await balloons(page);

  // The second balloon is selected after typing: link it back to the first.
  await page.getByLabel('Continues into').selectOption(first!.id);
  await expect.poll(async () => (await balloons(page))[1]!.link?.to).toBe(first!.id);
  expect(second!.kind).toBe('speech');
  await page.getByLabel('Continues into').selectOption('');
  await expect.poll(async () => (await balloons(page))[1]!.link).toBeNull();
});
