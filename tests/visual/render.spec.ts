/**
 * Pictures of rendered pages, compared with the ones in `baselines`. They are
 * drawn by the export renderer, so what changes here changes in exports.
 *
 * After a change that is meant to look different: `npm run visual:update`,
 * look at the new pictures, and commit them.
 */
import type { Page } from '@playwright/test';
import { builtinTemplates } from '../../src/core/layout';
import { AdjustmentTypeSchema, BalloonKindSchema, type AdjustmentType } from '../../src/core/model';
import { expect, test } from '../e2e/fixtures';
import { settle } from '../e2e/canvas-helpers';

type Api = Record<string, (input?: unknown) => Promise<Record<string, unknown>>>;
type VisualWin = { cbpm: Api; cbpmEditor: { openPage(id: string): void } };

// Spikes, clouds and bursts are shaped by their element's id, so ids have to repeat.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    let state = 1;
    crypto.getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      const bytes = array && new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      bytes?.forEach((_, i) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        bytes[i] = state >>> 24;
      });
      return array;
    };
  }),
);

/** Opens a new comic whose first page is ready to work on. */
async function open(page: Page, pages = 1) {
  await page.goto('/');
  const outline = await page.evaluate(
    (pagesPerChapter) =>
      (window as unknown as VisualWin).cbpm.createProject!({ name: 'Visual', pagesPerChapter }),
    pages,
  );
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await settle(page);
  return (outline.chapters as { pages: { id: string }[] }[])[0]!.pages.map((p) => p.id);
}

const call = (page: Page, method: string, input: unknown) =>
  page.evaluate(([m, i]) => (window as unknown as VisualWin).cbpm[m as string]!(i), [method, input] as const);

async function picture(page: Page, pageId: string, dpi: number): Promise<Buffer> {
  const { dataUrl } = (await call(page, 'renderPagePreview', { pageId, dpi })) as { dataUrl: string };
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

/** Pixels that may differ: a moved line or a missing letter is more than this. */
const LINE_ART = { maxDiffPixels: 40 };
/** WebGL rounds colors differently between graphics drivers. */
const PHOTO = { threshold: 0.05, maxDiffPixelRatio: 0.01 };

const compare = async (page: Page, pageId: string, name: string, dpi: number, tolerance: object = LINE_ART) =>
  expect.soft(await picture(page, pageId, dpi), name).toMatchSnapshot(`${name}.png`, tolerance);

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

test('layout templates', async ({ page }) => {
  const templates = builtinTemplates();
  const pages = await open(page, templates.length);
  for (const [i, { name }] of templates.entries()) {
    await call(page, 'applyTemplate', { pageIds: [pages[i]], template: name });
    await compare(page, pages[i]!, `template-${slug(name)}`, 36);
  }
});

test('balloon kinds', async ({ page }) => {
  const kinds = BalloonKindSchema.options;
  const pages = await open(page, kinds.length);
  for (const [i, kind] of kinds.entries()) {
    const pageId = pages[i]!;
    const tail = !['caption', 'narration'].includes(kind);
    await call(page, 'applyTemplate', { pageIds: [pageId], template: '2 rows' });
    await call(page, 'addBalloon', {
      pageId,
      kind,
      text: 'Meet me on the roof at midnight.',
      x: 60,
      y: 45,
      ...(tail ? { tailTarget: { x: 95, y: 85 } } : {}),
    });
    await call(page, 'addBalloon', { pageId, kind, text: 'Why?', x: 110, y: 150 });
    await compare(page, pageId, `balloon-${slug(kind)}`, 80);
  }
});

/** Settings that show what each adjustment does. */
const ADJUSTMENTS: Record<AdjustmentType, Record<string, unknown>> = {
  brightness: { amount: 40 },
  contrast: { amount: 50 },
  exposure: { ev: 1 },
  saturation: { amount: 80 },
  vibrance: { amount: 80 },
  hue: { shift: 90 },
  temperature: { temperature: 60 },
  colorize: {},
  grayscale: {},
  invert: {},
  threshold: { smooth: 10 },
  posterize: {},
  blur: { radius: 12 },
  sharpen: { amount: 300, radius: 4 },
  levels: { black: 60, white: 200, gamma: 1.4 },
  colorToTransparent: { keys: [{ color: '#2a9d4a', tolerance: 12, softness: 8, mode: 'global', seeds: [] }] },
  selectiveColor: { color: '#d62828' },
  halftone: { size: 14 },
};

/** A colorful picture with soft and hard edges, drawn in the page. */
const testImage = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 800;
    const g = canvas.getContext('2d')!;
    const sky = g.createLinearGradient(0, 0, 600, 800);
    sky.addColorStop(0, '#12305c');
    sky.addColorStop(0.5, '#e8804a');
    sky.addColorStop(1, '#f7e3b0');
    g.fillStyle = sky;
    g.fillRect(0, 0, 600, 800);
    const squares = ['#d62828', '#2a9d4a', '#2f6fde', '#f4d35e', '#ffffff', '#111111'];
    squares.forEach((color, i) => {
      g.fillStyle = color;
      g.fillRect(60 + (i % 3) * 170, 90 + Math.floor(i / 3) * 190, 130, 150);
    });
    const glow = g.createRadialGradient(300, 640, 10, 300, 640, 130);
    glow.addColorStop(0, '#ffffff');
    glow.addColorStop(1, '#ffffff00');
    g.fillStyle = glow;
    g.fillRect(150, 500, 300, 280);
    return canvas.toDataURL('image/png');
  });

test('image adjustments', async ({ page }) => {
  const types = AdjustmentTypeSchema.options;
  const pages = await open(page, types.length);
  const { assetId } = (await call(page, 'addAsset', { image: await testImage(page), name: 'Test' })) as {
    assetId: string;
  };
  for (const [i, type] of types.entries()) {
    const pageId = pages[i]!;
    // Over a color, so that transparency shows.
    await call(page, 'setFill', { targets: [pageId], fill: { type: 'color', color: '#b8e0d2' } });
    const layout = (await call(page, 'describeLayout', { pageId })) as { panels: { id: string }[] };
    const target = layout.panels[0]!.id;
    await call(page, 'setPanelImage', { panelId: target, image: assetId });
    await call(page, 'addAdjustment', { target, type, params: ADJUSTMENTS[type] });
    await compare(page, pageId, `adjust-${slug(type)}`, 48, PHOTO);
  }
});

test('sample comic', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('cbpm.tour.done', '1'));
  await page.reload();
  await page.getByRole('button', { name: 'Sample comic', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await settle(page);
  await page.evaluate(() => document.fonts.ready);
  const { chapters } = (await call(page, 'getProject', {})) as {
    chapters: { pages: { id: string; number: number }[] }[];
  };
  for (const { id, number } of chapters.flatMap((c) => c.pages)) {
    await compare(page, id, `sample-${String(number).padStart(2, '0')}`, 72);
  }
});
