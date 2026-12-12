/** A comic from start to finish, the way a person makes one, and back from its file. */
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import JSZip from 'jszip';
import { createComic, expect, test } from './fixtures';
import { clickAt, settle, toScreen, type Layer, type Win } from './canvas-helpers';

interface Point {
  x: number;
  y: number;
}
interface PanelShape {
  id: string;
  polygon: Point[];
  x: number;
  y: number;
  width: number;
  height: number;
}
type GoldenWin = Win & {
  cbpmPanels: (pageId: string) => { id: string; polygon: Point[] }[];
  cbpmRender: (pageId: string, options: { dpi: number; format: 'png' }) => Promise<{ change: number }>;
};
type Balloon = Layer & { text: string; containment: string; containerPanelId?: string };

/** The current page's panels, top to bottom, then left to right. */
const panels = async (page: Page): Promise<PanelShape[]> => {
  const list = await page.evaluate(() => {
    const w = window as unknown as GoldenWin;
    return w.cbpmPanels(w.cbpmEditor.currentPageId).map(({ id, polygon }) => ({ id, polygon }));
  });
  return list
    .map((p) => {
      const xs = p.polygon.map((q) => q.x);
      const ys = p.polygon.map((q) => q.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { ...p, x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
};

const balloon = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as GoldenWin;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.elements.find(
      (e) => e.type === 'balloon',
    ) as unknown as Balloon;
  });

async function drag(page: Page, from: Point, to: Point) {
  const a = await toScreen(page, from.x, from.y);
  const b = await toScreen(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Everything in the comic except what opening a copy changes. */
const contents = (page: Page) =>
  page.evaluate(() => {
    const {
      id: _,
      createdAt: _c,
      updatedAt: _u,
      ...rest
    } = (window as unknown as GoldenWin).cbpmStore.project as unknown as Record<string, unknown>;
    return rest;
  });

/** Draws the current page; returns how much its colors differ from the last time (0 to 255). */
const picture = (page: Page) =>
  page.evaluate(async () => {
    const w = window as unknown as GoldenWin;
    return (await w.cbpmRender(w.cbpmEditor.currentPageId, { dpi: 100, format: 'png' })).change;
  });

test('a comic from the first page to the exported file and back', async ({ page }) => {
  test.setTimeout(60_000);
  // Browsers without folder access save through downloads.
  await page.addInitScript(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await createComic(page, { name: 'Night Shift', chapters: 1, pages: 1 });

  // A second chapter, and one more page in it.
  await page.getByRole('button', { name: 'Add chapter' }).click();
  const title = page.getByLabel('Chapter title');
  if (await title.isVisible()) await title.press('Enter');
  await page.getByRole('button', { name: 'Add page after selection' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as GoldenWin).cbpmStore.project.chapters.map((c) => c.pageIds.length),
      ),
    )
    .toEqual([1, 2]);
  await settle(page);

  // A template, then one of its panels split in two.
  await page.getByRole('button', { name: 'Layout templates' }).click();
  const templates = page.getByRole('complementary', { name: 'Layout templates' });
  await templates.getByRole('button', { name: 'Apply 2 rows' }).click();
  await expect.poll(async () => (await panels(page)).length).toBe(2);
  await templates.getByRole('button', { name: 'Close templates' }).click();
  await settle(page);
  const lower = (await panels(page))[1]!;
  await clickAt(page, lower.x + lower.width / 2, lower.y + lower.height / 2);
  await page.getByLabel('Split into', { exact: true }).selectOption('columns');
  await page.getByRole('button', { name: 'Split into 2 columns' }).click();
  await expect.poll(async () => (await panels(page)).length).toBe(3);

  // The divider under the first panel goes down.
  await page.keyboard.press('Escape');
  const [top] = await panels(page);
  const gutterY = top!.y + top!.height + 1;
  await drag(page, { x: 50, y: gutterY }, { x: 50, y: gutterY + 20 });
  await expect.poll(async () => (await panels(page))[0]!.height).toBeGreaterThan(top!.height + 12);

  // A picture dropped from the desktop fills the first panel, and is moved inside it.
  const first = (await panels(page))[0]!;
  const middle = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
  const at = await toScreen(page, middle.x, middle.y);
  await page.evaluate(async ({ x, y }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500;
    canvas.height = 700;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#27406b';
    g.fillRect(0, 0, 1500, 700);
    g.fillStyle = '#ffd166';
    g.fillRect(200, 100, 300, 300);
    const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), 'image/png'));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([blob], 'Window.png', { type: 'image/png' }));
    const el = document.querySelector('[aria-label="Page canvas"]')!;
    const init = { dataTransfer, bubbles: true, cancelable: true, clientX: x, clientY: y };
    el.dispatchEvent(new DragEvent('dragover', init));
    el.dispatchEvent(new DragEvent('drop', init));
  }, at);
  const image = () =>
    page.evaluate((id) => {
      const w = window as unknown as GoldenWin;
      const p = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId] as unknown as {
        layout: { panels: { id: string; fill: { type: string; image?: { offsetX: number } } }[] };
      };
      return p.layout.panels.find((x) => x.id === id)!.fill.image ?? null;
    }, first.id);
  await expect.poll(image).not.toBeNull();
  await settle(page);
  await page.mouse.dblclick(at.x, at.y);
  const crop = page.getByRole('toolbar', { name: 'Crop image' });
  await expect(crop).toBeVisible();
  await drag(page, middle, { x: middle.x + 8, y: middle.y });
  await crop.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await image())!.offsetX).toBeGreaterThan(0);

  // A balloon near the bottom of the first panel, kept inside it.
  await page.keyboard.press('b');
  await clickAt(page, first.x + first.width * 0.7, first.y + first.height - 16);
  await page.keyboard.type('Did you hear that?');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await balloon(page))?.text).toBe('Did you hear that?');
  await page.getByRole('button', { name: 'Keep inside panel' }).click();
  await expect.poll(async () => (await balloon(page)).containment).toBe('contain');
  const placed = await balloon(page);
  expect(placed.containerPanelId).toBe(first.id);

  // The panel gets much smaller: the balloon goes with it and stays inside.
  await page.keyboard.press('Escape');
  const edge = first.y + first.height + 1;
  await drag(page, { x: 50, y: edge }, { x: 50, y: edge - 45 });
  await expect.poll(async () => (await panels(page))[0]!.height).toBeLessThan(first.height - 30);
  const small = (await panels(page))[0]!;
  const b = await balloon(page);
  expect(b.y).toBeLessThan(placed.y);
  expect(b.x).toBeGreaterThanOrEqual(small.x - 0.01);
  expect(b.y).toBeGreaterThanOrEqual(small.y - 0.01);
  expect(b.x + b.width).toBeLessThanOrEqual(small.x + small.width + 0.01);
  expect(b.y + b.height).toBeLessThanOrEqual(small.y + small.height + 0.01);

  // PNG export: with no folder access it comes as a ZIP.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByLabel('Resolution').selectOption('72');
  await expect(dialog.getByRole('button', { name: 'Choose folder…' })).toHaveCount(0);
  let download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export 3 pages' }).click();
  const zipFile = await download;
  expect(zipFile.suggestedFilename()).toBe('Night Shift.zip');
  const zip = await JSZip.loadAsync(await readFile(await zipFile.path()));
  const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir);
  expect(names).toHaveLength(3);
  for (const name of names) {
    expect((await zip.file(name)!.async('nodebuffer')).subarray(1, 4).toString(), name).toBe('PNG');
  }

  // The same comic from its .cbpm: the same document and the same picture.
  await dialog.getByRole('button', { name: 'Export again' }).click();
  await dialog.getByRole('tab', { name: '.cbpm' }).click();
  download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export 3 pages' }).click();
  const file = await (await download).path();
  await dialog.getByRole('button', { name: 'Done' }).click();
  const original = await contents(page);
  await picture(page);
  const id = () =>
    page.evaluate(
      () => (window as unknown as { cbpmStore: { project: { id: string } } }).cbpmStore.project.id,
    );
  const originalId = await id();
  const currentPage = await page.evaluate(() => (window as unknown as GoldenWin).cbpmEditor.currentPageId);

  await page.getByRole('button', { name: 'All comics' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file…' }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect.poll(id).not.toBe(originalId);
  expect(await contents(page)).toEqual(original);
  await page.evaluate((pageId) => {
    (window as unknown as { cbpmEditor: { openPage(id: string): void } }).cbpmEditor.openPage(pageId);
  }, currentPage);
  await settle(page);
  expect(await picture(page)).toBeLessThanOrEqual(2);
});
