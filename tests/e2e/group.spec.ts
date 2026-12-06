import { createComic, expect, test } from './fixtures';
import { addShapes, clickAt, elements, selection, shape, stage, toScreen } from './canvas-helpers';

test('group, edit inside, leave and ungroup', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await clickAt(page, 50, 55);
  await clickAt(page, 115, 135, ['Shift']);
  await page.keyboard.press('Control+g');
  await expect.poll(async () => (await elements(page)).map((e) => e.type)).toEqual(['group']);
  const groupId = (await elements(page))[0]!.id;
  await expect.poll(() => selection(page)).toEqual([groupId]);

  // Double-click enters the group; clicks then pick its children.
  const a = await toScreen(page, 50, 55);
  await page.mouse.dblclick(a.x, a.y);
  await expect(page.getByRole('status').filter({ hasText: 'Editing' })).toBeVisible();
  await clickAt(page, 50, 55);
  await expect.poll(() => selection(page)).toEqual(['el_a']);

  // Esc clears the selection, a second Esc leaves the group and selects it.
  await page.keyboard.press('Escape');
  await expect.poll(() => selection(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status').filter({ hasText: 'Editing' })).toBeHidden();
  await expect.poll(() => selection(page)).toEqual([groupId]);

  await page.keyboard.press('Control+Shift+g');
  await expect.poll(async () => (await elements(page)).map((e) => e.id)).toEqual(['el_a', 'el_b']);
  await expect.poll(() => selection(page)).toEqual(['el_a', 'el_b']);
});

test('align and distribute from the Arrange panel', async ({ page }) => {
  await createComic(page);
  await addShapes(page, [
    shape('el_a', 30, 40, 20, 20),
    shape('el_b', 60, 70, 10, 10),
    shape('el_c', 120, 50, 20, 20),
  ]);
  await clickAt(page, 150, 200);
  await stage(page).focus();
  await page.keyboard.press('Control+a');
  await expect.poll(async () => (await selection(page)).length).toBe(3);

  await page.getByRole('button', { name: 'Align top' }).click();
  await expect.poll(async () => (await elements(page)).map((e) => e.y)).toEqual([40, 40, 40]);

  await page.getByRole('button', { name: 'Equal horizontal spacing' }).click();
  // Outer boxes stay; gaps become (140 - 30 - 50) / 2 = 30 → B starts at 80.
  await expect.poll(async () => (await elements(page)).map((e) => e.x)).toEqual([30, 80, 120]);

  await page.getByLabel('Align to', { exact: true }).selectOption('page');
  await page.getByRole('button', { name: 'Align left' }).click();
  await expect.poll(async () => (await elements(page)).map((e) => e.x)).toEqual([0, 0, 0]);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await elements(page)).map((e) => e.x)).toEqual([30, 80, 120]);
});
