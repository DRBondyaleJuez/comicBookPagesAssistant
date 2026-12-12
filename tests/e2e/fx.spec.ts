import { expect, test } from './fixtures';
import { clickAt, settle, stage, toScreen } from './canvas-helpers';

type FxWin = {
  cbpmStore: {
    project: {
      settings: unknown;
      pages: Record<
        string,
        {
          layout: {
            panels: { id: string; fill: { type: string; tone?: { value: number } }; shadow: unknown }[];
          };
          elements: {
            id: string;
            type: string;
            clipPanelId?: string | null;
            blendMode?: string;
            effect?: { kind: string; count?: number; center?: { x: number; y: number } };
          }[];
        }
      >;
    };
  };
  cbpmEditor: { currentPageId: string; selectedPanelIds: string[]; selectedElementIds: string[] };
};

type Box = { x: number; y: number; width: number; height: number };

const current = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const w = window as unknown as FxWin;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!;
  });

/** Bounding boxes of the current page's panels, in page mm. */
const panelBoxes = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => {
    const layout = await import('/src/core/layout/index.ts' as string);
    const geometry = await import('/src/core/geometry/index.ts' as string);
    const w = window as unknown as FxWin;
    const p = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!;
    return (
      layout.computePanels(p.layout, w.cbpmStore.project.settings) as { id: string; polygon: unknown }[]
    ).map((s) => ({ id: s.id, box: geometry.boundingBox(s.polygon) as Box }));
  });

/** Opens the sample comic on page 3 (a 2 × 3 grid) without the tour. */
async function openGridPage(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('cbpm.tour.done', '1'));
  await page.getByRole('button', { name: 'Sample comic', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await page.getByRole('treeitem', { name: 'Page 3, Static' }).click();
  await settle(page);
}

/** Clicks an empty corner of a panel (balloons sit near the top). */
async function selectPanel(page: import('@playwright/test').Page, box: Box) {
  await clickAt(page, box.x + 4, box.y + box.height - 4);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as FxWin).cbpmEditor.selectedPanelIds.length))
    .toBe(1);
}

test('focus lines go into the selected panel and their center can be dragged', async ({ page }) => {
  await openGridPage(page);
  const [, target] = await panelBoxes(page);
  await selectPanel(page, target!.box);

  await stage(page).focus();
  await page.keyboard.press('Shift+F');
  const gallery = page.getByRole('complementary', { name: 'Comic effects' });
  await expect(gallery).toBeVisible();
  await expect(
    gallery.getByRole('region', { name: 'Focus lines' }).getByText('Lines go in the selected panel'),
  ).toBeVisible();
  await gallery.getByRole('button', { name: 'Focus lines: Dramatic' }).click();

  const fx = async () => (await current(page)).elements.find((e) => e.type === 'fx')!;
  await expect.poll(async () => (await fx())?.clipPanelId).toBe(target!.id);
  // Lines go under the lettering.
  expect((await current(page)).elements[0]!.type).toBe('fx');
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector.getByRole('heading', { name: 'Focus lines' })).toBeVisible();

  // Drag the center handle to the right and down.
  await gallery.getByRole('button', { name: 'Close effects' }).click();
  const { box } = target!;
  const from = await toScreen(page, box.x + box.width / 2, box.y + box.height / 2);
  const to = await toScreen(page, box.x + box.width * 0.75, box.y + box.height * 0.7);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await fx()).effect!.center!.x).toBeCloseTo(0.75, 1);
  expect((await fx()).effect!.center!.y).toBeCloseTo(0.7, 1);
  // One undo step puts it back.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await fx()).effect!.center!.x).toBe(0.5);

  // The inspector edits the effect.
  const lines = inspector.getByRole('textbox', { name: 'Lines', exact: true });
  await lines.fill('40');
  await lines.press('Enter');
  await expect.poll(async () => (await fx()).effect!.count).toBe(40);
});

test('screentones, panel shadows and paper textures from the gallery', async ({ page }) => {
  await openGridPage(page);
  const boxes = await panelBoxes(page);
  await selectPanel(page, boxes[2]!.box);
  await page.getByRole('button', { name: 'Comic effects' }).click();
  const gallery = page.getByRole('complementary', { name: 'Comic effects' });

  await gallery.getByRole('button', { name: 'Screentone: Dots 30 %' }).click();
  const panel = async (i: number) => (await current(page)).layout.panels.find((p) => p.id === boxes[i]!.id)!;
  await expect.poll(async () => (await panel(2)).fill.tone?.value).toBe(0.3);
  // The panel inspector shows the tone, and edits it.
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector.getByRole('switch', { name: 'Screentone' })).toBeChecked();
  await inspector.getByRole('combobox', { name: 'Screen' }).selectOption('lines');
  await expect
    .poll(async () => (await panel(2)).fill)
    .toMatchObject({ type: 'tone', tone: { pattern: 'lines' } });

  await gallery.getByRole('button', { name: 'Panel shadow: Soft' }).click();
  await expect.poll(async () => (await panel(2)).shadow).not.toBeNull();
  expect((await panel(0)).shadow).toBeNull();
  await expect(inspector.getByRole('switch', { name: 'Drop shadow' })).toBeChecked();

  // With nothing selected, shadows go under every panel.
  await stage(page).focus();
  await page.keyboard.press('Escape');
  await expect(gallery.getByText('Shadows go under every panel of the page')).toBeVisible();
  await gallery.getByRole('button', { name: 'Panel shadow: Hard' }).click();
  await expect
    .poll(async () => (await current(page)).layout.panels.every((p) => p.shadow !== null))
    .toBe(true);

  // A tone needs a target.
  await gallery.getByRole('button', { name: 'Screentone: Dots 10 %' }).click();
  await expect(page.getByText('Select panels or shapes to fill them with a screentone.')).toBeVisible();

  // Paper texture: over everything, multiplied.
  await gallery.getByRole('button', { name: 'Paper texture: Newsprint' }).click();
  await expect
    .poll(async () => (await current(page)).elements.at(-1))
    .toMatchObject({ type: 'fx', blendMode: 'multiply', effect: { kind: 'texture' } });
  await expect(inspector.getByRole('heading', { name: 'Paper texture' })).toBeVisible();
});
