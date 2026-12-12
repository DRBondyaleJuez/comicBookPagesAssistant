import { createComic, expect, test } from './fixtures';
import { addShapes, clickAt, elements, selection, shape } from './canvas-helpers';

function group(id: string, children: ReturnType<typeof shape>[]) {
  return {
    id,
    type: 'group',
    name: '',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    zLayer: 'above',
    children,
  };
}

async function openLayers(page: import('@playwright/test').Page) {
  await page.getByRole('tab', { name: 'Layers' }).click();
  return page.getByRole('tree', { name: 'Layers' });
}

test('rows and canvas share the selection', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  const tree = await openLayers(page);
  await expect(tree.getByRole('treeitem', { level: 2 })).toHaveCount(4); // 2 shapes, 1 panel, background
  await tree.getByRole('treeitem', { name: 'Rectangle' }).first().click();
  await expect.poll(() => selection(page)).toEqual(['el_b']); // the top row is the top of the stack

  await clickAt(page, 50, 55);
  await expect(tree.getByRole('treeitem', { selected: true })).toHaveCount(1);
  await expect.poll(() => selection(page)).toEqual(['el_a']);
});

test('rename, hide and lock from the list; locked elements ignore canvas clicks', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  const tree = await openLayers(page);
  const rows = tree.getByRole('treeitem', { name: 'Rectangle' });

  await rows.last().dblclick();
  const input = page.getByRole('textbox', { name: 'Layer name' });
  await input.fill('Sky');
  await input.press('Enter');
  await expect(tree.getByRole('treeitem', { name: 'Sky' })).toBeVisible();
  await expect.poll(async () => (await elements(page))[0]!.name).toBe('Sky');

  await tree.getByRole('button', { name: 'Hide Sky' }).click();
  await expect.poll(async () => (await elements(page))[0]!.visible).toBe(false);
  await tree.getByRole('button', { name: 'Show Sky' }).click();

  await tree.getByRole('button', { name: 'Lock Sky' }).click();
  await expect.poll(async () => (await elements(page))[0]!.locked).toBe(true);
  await page.keyboard.press('Escape');
  await clickAt(page, 50, 55);
  await expect.poll(() => selection(page)).toEqual([]);
});

test('drag rows between layers and into a group', async ({ page }) => {
  await createComic(page);
  await addShapes(page, [
    group('el_g', [shape('el_c', 20, 150, 10, 10), shape('el_d', 40, 150, 10, 10)]),
    shape('el_e', 100, 40, 20, 20),
  ]);
  const tree = await openLayers(page);
  const row = (name: string) => tree.getByRole('treeitem', { name, exact: true });

  // Onto the "Below panels" heading.
  await row('Rectangle').first().dragTo(tree.getByText('Below panels'));
  await expect.poll(async () => (await elements(page)).find((e) => e.id === 'el_e')!.zLayer).toBe('below');

  // Into the middle of the group row.
  await row('Rectangle').first().dragTo(row('Group'));
  await expect
    .poll(async () => (await elements(page)).find((e) => e.id === 'el_g')!.children!.map((c) => c.id))
    .toEqual(['el_c', 'el_d', 'el_e']);
  await expect(row('Group')).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await elements(page)).length).toBe(2);
});
