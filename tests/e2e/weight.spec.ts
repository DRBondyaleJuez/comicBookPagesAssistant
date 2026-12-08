import { createComic, expect, test } from './fixtures';

type Win = {
  cbpmStore: {
    project: { assets: Record<string, unknown>; chapters: { pageIds: string[] }[] };
    dispatch(c: { type: string; payload: unknown }): unknown;
  };
};

test('the weight dashboard shows sizes, estimates and removes unused images', async ({ page }) => {
  await createComic(page, { chapters: 2, pages: 2 });

  // Two images: one placed in a panel, one left unused in the library.
  const png = (color: string) =>
    page.evaluate(async (color) => {
      const canvas = new OffscreenCanvas(300, 200);
      const g = canvas.getContext('2d')!;
      g.fillStyle = color;
      g.fillRect(0, 0, 300, 200);
      g.fillStyle = '#fff';
      g.fillRect(40, 40, 120, 60);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
    }, color);
  await page.getByRole('button', { name: 'Asset library' }).click();
  const drawer = page.getByRole('complementary', { name: 'Asset library' });
  await drawer.getByLabel('Image files').setInputFiles([
    { name: 'Used.png', mimeType: 'image/png', buffer: Buffer.from(await png('#36c'), 'base64') },
    { name: 'Spare.png', mimeType: 'image/png', buffer: Buffer.from(await png('#c63'), 'base64') },
  ]);
  await expect(drawer.getByRole('listitem', { name: 'Spare' })).toBeVisible();
  await page.evaluate(async () => {
    // Loaded from the dev server, so the path is the served one.
    const modelUrl = '/src/core/model/index.ts';
    const { createImageFill } = (await import(/* @vite-ignore */ modelUrl)) as {
      createImageFill: (id: string) => unknown;
    };
    const s = (window as unknown as Win).cbpmStore;
    const [used] = Object.entries(s.project.assets).find(([, a]) => (a as { name: string }).name === 'Used')!;
    const pageId = s.project.chapters[0]!.pageIds[0]!;
    const project = s.project as unknown as {
      pages: Record<string, { layout: { panels: { id: string }[] } }>;
    };
    const panelId = project.pages[pageId]!.layout.panels[0]!.id;
    s.dispatch({ type: 'panel.setImage', payload: { pageId, panelId, image: createImageFill(used) } });
  });
  await page.getByRole('button', { name: 'Close asset library' }).click();

  // The status bar chip counts the images; it opens the dashboard.
  const chip = page.getByRole('button', { name: /^Comic size / });
  await expect(chip).toContainText('KB');
  await chip.click();
  const dash = page.getByRole('complementary', { name: 'Comic weight' });
  await expect(dash.getByTestId('weight-total')).toHaveText((await chip.innerText()).trim());
  await expect(dash.getByRole('img', { name: /^Size split: Images/ })).toBeVisible();
  await expect(dash.getByRole('heading', { name: 'By chapter' })).toBeVisible();
  await expect(dash.getByRole('button', { name: /^Page \d/ })).toHaveCount(4);
  await expect(dash.getByText('Used', { exact: true })).toBeVisible();
  await expect(dash.getByText('300 × 200 · PNG · Page 1')).toBeVisible();
  await expect(dash.getByText(/1 image not used on any page/)).toBeVisible();

  // Estimates come from sample renders.
  const table = dash.getByRole('table');
  await expect(table.getByRole('row', { name: /^PNG pages ≈ .+ ≈ / })).toBeVisible({ timeout: 15_000 });
  await expect(table.getByRole('row', { name: /^\.cbpm file ≈ / })).toBeVisible();
  await expect(dash.getByRole('meter', { name: 'Browser storage used' })).toBeVisible();

  // One-click fix: remove the unused image (undoable).
  await dash.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => Object.keys((window as unknown as Win).cbpmStore.project.assets).length))
    .toBe(1);
  await expect(dash.getByText(/not used on any page/)).toBeHidden();

  // Clicking a page row opens that page.
  await dash.getByRole('button', { name: /^Page 3/ }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const w = window as unknown as Win & { cbpmEditor: { currentPageId: string } };
        return w.cbpmEditor.currentPageId === w.cbpmStore.project.chapters[1]!.pageIds[0];
      }),
    )
    .toBe(true);
  await dash.getByRole('button', { name: 'Close comic weight' }).click();
  await expect(dash).toBeHidden();
});
