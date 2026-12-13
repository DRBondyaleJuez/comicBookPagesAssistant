/**
 * Takes the pictures in docs/images that README.md and docs/user-guide.md show.
 * Run `npm run docs:images` after the interface changes, and look at them.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import * as upng from '@pdf-lib/upng';
import type { Locator, Page } from '@playwright/test';
import { settle, toScreen, type Win } from '../e2e/canvas-helpers';
import { createComic, expect, test as base } from '../e2e/fixtures';
import { operator, TOWER_PAGE } from './art';

const FOLDER = 'docs/images';
// A CommonJS package: in Node its functions are deeper than its types say.
type Upng = typeof upng & { default?: Upng };
let UPNG = upng as Upng;
while (!UPNG.encode) UPNG = UPNG.default!;
type Api = Record<string, (input?: unknown) => Promise<Record<string, unknown>>>;
type DocsWin = Win & { cbpm: Api };
interface Pane {
  id: string;
  polygon: { x: number; y: number }[];
}

const test = base.extend({
  page: async ({ page }, use) => {
    // Generated shapes (spikes, bursts) follow their ids: make those repeat.
    await page.addInitScript(() => {
      let state = 1;
      crypto.getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
        const bytes = array && new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        bytes?.forEach((_, i) => {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          bytes[i] = state >>> 24;
        });
        return array;
      };
    });
    await use(page);
  },
});

const call = (page: Page, method: string, input?: unknown) =>
  page.evaluate(([m, i]) => (window as unknown as DocsWin).cbpm[m as string]!(i), [method, input] as const);

/** Fewer colors make the files about a third of the size, with no visible difference. */
async function save(name: string, frames: Buffer[], delay = 0) {
  const images = frames.map((f) => UPNG.decode(new Uint8Array(f).buffer));
  const { width, height } = images[0]!;
  const bytes = UPNG.encode(
    images.map((i) => UPNG.toRGBA8(i)[0]!),
    width,
    height,
    256,
    delay ? frames.map((_, i) => (i === frames.length - 1 ? 1200 : delay)) : undefined,
  );
  await mkdir(FOLDER, { recursive: true });
  await writeFile(`${FOLDER}/${name}.png`, Buffer.from(bytes));
}

async function shoot(page: Page, name: string, target: Page | Locator = page) {
  // Give thumbnails, fonts and transitions time to finish.
  await page.waitForTimeout(1500);
  await save(name, [await target.screenshot({ animations: 'disabled' })]);
}

async function place(page: Page, panelId: string, { name, source }: { name: string; source: string }) {
  const { assetId } = await call(page, 'addAsset', { image: source, name });
  await call(page, 'setPanelImage', { panelId, image: assetId });
}

/** Opens the sample comic on its second page, with art in the panels. */
async function openSample(page: Page): Promise<Pane[]> {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('cbpm.tour.done', '1'));
  await page.getByRole('button', { name: 'Sample comic', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  const { chapters } = (await call(page, 'getProject')) as {
    chapters: { pages: { id: string }[] }[];
  };
  const pageId = chapters[0]!.pages[1]!.id;
  await page.evaluate((id) => {
    const w = window as unknown as { cbpmEditor: { openPage(id: string): void } };
    w.cbpmEditor.openPage(id);
  }, pageId);
  await settle(page);
  const { panels } = (await call(page, 'describeLayout', { pageId })) as { panels: Pane[] };
  for (const [i, art] of TOWER_PAGE.entries()) await place(page, panels[i]!.id, art);
  await page.waitForTimeout(600);
  return panels;
}

const middle = ({ polygon }: Pane) => {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

async function clickPanel(page: Page, panel: Pane) {
  const { x, y } = middle(panel);
  const p = await toScreen(page, x, y + 10);
  await page.mouse.click(p.x, p.y);
}

test.describe('dark', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });

  test('editor', async ({ page }) => {
    const panels = await openSample(page);
    await clickPanel(page, panels[0]!);
    await shoot(page, 'editor');
  });
});

test('home', async ({ page }) => {
  await openSample(page);
  await page.waitForTimeout(2500); // saved, with its cover
  await page.getByRole('button', { name: 'All comics' }).click();
  await expect(page.getByRole('heading', { name: 'Your comics' })).toBeVisible();
  await shoot(page, 'home');
});

test('page format', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New comic' }).first().click();
  await page.getByLabel('Title').fill('The Midnight Courier');
  await page.getByRole('button', { name: 'Next' }).click();
  await shoot(page, 'page-format', page.getByRole('dialog'));
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('radio', { name: 'Layout template' }).check();
  await shoot(page, 'start-with', page.getByRole('dialog'));
});

test('splitting and dividers', async ({ page }) => {
  await createComic(page, { name: 'The Midnight Courier', chapters: 1, pages: 2 });
  await settle(page);
  const { width, height } = (await page.evaluate(
    () => (window as unknown as { cbpmStore: { project: { settings: unknown } } }).cbpmStore.project.settings,
  )) as { width: number; height: number };
  const canvas = page.getByRole('application', { name: 'Page canvas' });
  const at = (x: number, y: number) => toScreen(page, width * x, height * y);
  const frames: Buffer[] = [];
  const box = (await canvas.boundingBox())!;
  const frame = async () => {
    await page.waitForTimeout(60);
    frames.push(await page.screenshot({ clip: clip! }));
  };
  const corner = await at(0, 0);
  const end = await at(1, 1);
  const clip = {
    x: Math.max(box.x, Math.round(corner.x - 30)),
    y: Math.max(box.y, Math.round(corner.y - 20)),
    width: Math.round(end.x - corner.x + 60),
    height: Math.round(end.y - corner.y + 24), // ends above the canvas hint
  };
  const move = async (from: [number, number], to: [number, number], steps: number, record = true) => {
    for (let i = 0; i <= steps; i++) {
      const p = await at(
        from[0] + ((to[0] - from[0]) * i) / steps,
        from[1] + ((to[1] - from[1]) * i) / steps,
      );
      await page.mouse.move(p.x, p.y);
      if (record) await frame();
    }
  };

  // Split tool: rows, then columns (Tab turns the line).
  await page.keyboard.press('s');
  await move([0.5, 0.2], [0.5, 0.4], 5);
  await page.mouse.down();
  await page.mouse.up();
  await frame();
  await page.keyboard.press('Tab');
  await move([0.3, 0.7], [0.5, 0.7], 5);
  await page.mouse.down();
  await page.mouse.up();
  await frame();
  // Select tool: drag the divider between the rows; the columns follow.
  await page.keyboard.press('v');
  await move([0.7, 0.6], [0.7, 0.4], 3);
  await page.mouse.down();
  await move([0.7, 0.4], [0.7, 0.62], 8);
  await move([0.7, 0.62], [0.7, 0.5], 5);
  await page.mouse.up();
  await frame();
  await save('splitting', frames, 110);
});

test('nodes', async ({ page }) => {
  await createComic(page, { name: 'The Midnight Courier', chapters: 1, pages: 2 });
  await settle(page);
  const pageId = await page.evaluate(() => (window as unknown as Win).cbpmEditor.currentPageId);
  await call(page, 'applyTemplate', { pageIds: [pageId], template: 'Action diagonals' });
  await page.keyboard.press('n');
  await shoot(page, 'nodes', page.getByRole('application', { name: 'Page canvas' }));
});

test('templates', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Layout templates' }).click();
  await shoot(page, 'templates');
});

test('cropping an image', async ({ page }) => {
  const panels = await openSample(page);
  const { x, y } = middle(panels[3]!);
  const p = await toScreen(page, x, y + 10);
  await page.mouse.dblclick(p.x, p.y);
  await expect(page.getByRole('toolbar', { name: 'Crop image' })).toBeVisible();
  await shoot(page, 'crop', page.getByRole('application', { name: 'Page canvas' }));
});

test('image editor', async ({ page }) => {
  const panels = await openSample(page);
  const dialog = page.getByRole('dialog', { name: /Edit image/ });
  const add = async (adjustment: string) => {
    await dialog.getByRole('button', { name: 'Add adjustment' }).click();
    await page.getByRole('menuitem', { name: adjustment }).click();
  };

  await clickPanel(page, panels[1]!);
  await page.getByRole('button', { name: 'Edit image…' }).click();
  await add('Selective color');
  await dialog.getByLabel('Preset').selectOption({ label: 'Noir red' });
  await dialog.getByRole('button', { name: 'Compare before and after' }).click();
  await shoot(page, 'selective-color', dialog);
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await place(page, panels[3]!.id, { name: 'Operator, green screen', source: operator('#2fbf4f') });
  await clickPanel(page, panels[3]!);
  await page.getByRole('button', { name: 'Edit image…' }).click();
  await add('Color to transparent');
  const box = (await dialog.getByLabel('Image preview').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await expect(dialog.getByRole('option', { name: /Key 1/ })).toBeVisible();
  await shoot(page, 'color-to-transparent', dialog);
});

test('lettering', async ({ page }) => {
  await openSample(page);
  const balloon = await page.evaluate(() => {
    const w = window as unknown as Win;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.elements.at(-1)!;
  });
  const p = await toScreen(page, balloon.x + balloon.width / 2, balloon.y + balloon.height / 2);
  await page.mouse.click(p.x, p.y);
  await shoot(page, 'lettering');
});

test('storyboard', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Storyboard' }).click();
  await shoot(page, 'storyboard');
});

test('weight', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: /^Comic size / }).click();
  await page.waitForTimeout(6000); // the export estimates
  await shoot(page, 'weight');
});

test('export', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await shoot(page, 'export', page.getByRole('dialog'));
});
