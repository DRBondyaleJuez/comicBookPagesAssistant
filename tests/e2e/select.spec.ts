import { createComic, expect, test } from './fixtures';
import { addShapes, clickAt, elements, selection, settle, stage, toScreen } from './canvas-helpers';

test('click selects, drag moves in one undo step, Escape clears', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await clickAt(page, 50, 55);
  await expect.poll(() => selection(page)).toEqual(['el_a']);
  await expect(page.getByRole('heading', { name: 'Transform' })).toBeVisible();

  const from = await toScreen(page, 50, 55);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Ctrl turns snapping off so the drop lands exactly under the pointer.
  await page.keyboard.down('Control');
  const to = await toScreen(page, 63, 55);
  await page.mouse.move((from.x + to.x) / 2, from.y, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect.poll(async () => (await elements(page))[0]!.x).toBeCloseTo(43, 0);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await elements(page))[0]!.x).toBe(30);

  await page.keyboard.press('Escape');
  await expect.poll(() => selection(page)).toEqual([]);
});

test('shift-click and box selection; Delete removes and undo restores', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await clickAt(page, 50, 55);
  await clickAt(page, 115, 135, ['Shift']);
  await expect.poll(() => selection(page)).toEqual(['el_a', 'el_b']);

  await clickAt(page, 140, 20);
  await expect.poll(() => selection(page)).toEqual([]);

  // Box-select from empty space across both shapes.
  const a = await toScreen(page, 20, 25);
  const b = await toScreen(page, 120, 130);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await selection(page)).sort()).toEqual(['el_a', 'el_b']);

  await page.keyboard.press('Delete');
  await expect.poll(async () => (await elements(page)).length).toBe(0);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await elements(page)).length).toBe(2);
});

test('arrow keys nudge and repeated nudges undo together', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await clickAt(page, 50, 55);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => (await elements(page))[0]!.x).toBeCloseTo(33);
  await expect.poll(async () => (await elements(page))[0]!.y).toBeCloseTo(50);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await elements(page))[0]!).toMatchObject({ x: 30, y: 40 });
});

test('z-order shortcuts and the canvas menu', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await clickAt(page, 50, 55);
  await page.keyboard.press('Control+]');
  await expect.poll(async () => (await elements(page)).map((e) => e.id)).toEqual(['el_b', 'el_a']);

  const p = await toScreen(page, 50, 55);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Move below panels' }).click();
  await expect.poll(async () => (await elements(page)).find((e) => e.id === 'el_a')!.zLayer).toBe('below');
});

test('duplicate, copy and paste onto another page', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await clickAt(page, 50, 55);
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await elements(page)).length).toBe(3);
  const copy = (await elements(page))[1]!;
  expect(copy).toMatchObject({ x: 35, y: 45 });
  await expect.poll(() => selection(page)).toEqual([copy.id]);

  await page.keyboard.press('Control+c');
  await page.getByRole('treeitem', { name: 'Page 2' }).click();
  await settle(page);
  await stage(page).focus();
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await elements(page)).map((e) => [e.x, e.y])).toEqual([[35, 45]]);
});

test('the inspector rotates the selection', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await clickAt(page, 115, 135);
  const rotation = page.getByLabel('Rotation');
  await rotation.fill('30');
  await rotation.press('Enter');
  await expect.poll(async () => (await elements(page))[1]!.rotation).toBe(30);
});
