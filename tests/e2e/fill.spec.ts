import type { Page } from '@playwright/test';
import { addShapes, clickAt, settle, shape, stage, toScreen } from './canvas-helpers';
import { createComic, expect, test } from './fixtures';

type Stop = { offset: number; color: string };
type Gradient = {
  type: string;
  kind: string;
  stops: Stop[];
  angle: number;
  center: { x: number; y: number };
  radius: number;
};
type FillWin = {
  cbpmStore: {
    project: {
      settings: { width: number; height: number; bleed: number };
      gradients: { name: string }[];
      pages: Record<
        string,
        { background: Gradient; layout: { panels: { id: string; fill: Gradient }[] }; elements: unknown[] }
      >;
    };
    dispatch: (c: unknown) => unknown;
    undo: () => void;
    history: { entries: { label: string }[]; index: number };
  };
  cbpmEditor: { currentPageId: string };
  cbpmRender: (id: string, o: Record<string, unknown>) => Promise<{ pixels: number[][] }>;
};

const current = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as FillWin;
    return w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!;
  });
const steps = (page: Page) =>
  page.evaluate(() => (window as unknown as FillWin).cbpmStore.history.entries.length);
const setFill = (page: Page, targets: unknown[], fill: unknown) =>
  page.evaluate(
    (p) => {
      const w = window as unknown as FillWin;
      w.cbpmStore.dispatch({ type: 'fill.set', payload: { pageId: w.cbpmEditor.currentPageId, ...p } });
    },
    { targets, fill },
  );
/** Colors of the exported page at points in page mm. */
const exported = (page: Page, points: [number, number][], options: Record<string, unknown> = {}) =>
  page.evaluate(
    async ({ points, options }) => {
      const w = window as unknown as FillWin;
      const { width, height } = w.cbpmStore.project.settings;
      const result = await w.cbpmRender(w.cbpmEditor.currentPageId, {
        dpi: 72,
        format: 'png',
        ...options,
        sample: points.map(([x, y]) => [x / width, y / height]),
      });
      return result.pixels;
    },
    { points, options },
  );

function near(actual: number[], expected: number[], tolerance = 6) {
  for (let i = 0; i < expected.length; i++)
    expect(Math.abs(actual[i]! - expected[i]!), `${actual} is not close to ${expected}`).toBeLessThanOrEqual(
      tolerance,
    );
}

const linear = (stops: [number, string][], angle = 90) => ({
  type: 'gradient',
  kind: 'linear',
  stops: stops.map(([offset, color]) => ({ offset, color })),
  angle,
  center: { x: 0.5, y: 0.5 },
  radius: 1,
});

test('edits panel and page gradients in the fill picker, and exports them', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const { width, height, bleed } = await page.evaluate(
    () => (window as unknown as FillWin).cbpmStore.project.settings,
  );
  await clickAt(page, width / 2, height / 2);

  // A panel: solid color first, then a gradient that starts from it.
  const kinds = page.getByRole('radiogroup', { name: 'Fill' });
  await kinds.getByRole('radio', { name: 'Solid' }).click();
  await page.getByRole('button', { name: '#e2471f' }).last().click();
  await kinds.getByRole('radio', { name: 'Gradient' }).click();
  const panelFill = async () => (await current(page)).layout.panels[0]!.fill;
  await expect.poll(async () => (await panelFill()).type).toBe('gradient');
  expect((await panelFill()).stops[0]!.color).toBe('#e2471f');

  // Pressing the bar adds a stop and dragging moves it, all in one undo step.
  const bar = page.getByTestId('stop-bar');
  const box = (await bar.boundingBox())!;
  const before = await steps(page);
  await page.mouse.move(box.x + box.width * 0.3, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + 8, { steps: 3 });
  await page.waitForTimeout(700);
  await page.mouse.move(box.x + box.width * 0.7, box.y + 8, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => (await panelFill()).stops.length).toBe(3);
  expect((await panelFill()).stops[1]!.offset).toBeCloseTo(0.7, 1);
  expect(await steps(page)).toBe(before + 1);

  // Keyboard: arrows move the focused stop, Delete removes it and not the panel.
  const middle = bar.getByRole('slider', { name: 'Stop 2' });
  await middle.focus();
  await middle.press('Shift+ArrowLeft');
  await expect.poll(async () => (await panelFill()).stops[1]!.offset).toBeCloseTo(0.6, 1);
  await middle.press('Delete');
  await expect.poll(async () => (await panelFill()).stops.length).toBe(2);
  expect((await current(page)).layout.panels).toHaveLength(1);

  // Reverse, then a preset, then save it and use it on the page.
  await page.getByRole('button', { name: 'Reverse gradient' }).click();
  await expect.poll(async () => (await panelFill()).stops[1]!.color).toBe('#e2471f');
  await page.getByRole('button', { name: 'Fire', exact: true }).click();
  await expect.poll(async () => (await panelFill()).stops.length).toBe(3);
  await page.getByRole('button', { name: 'Save gradient…' }).click();
  await page.getByRole('textbox', { name: 'Gradient name' }).fill('Blast');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Saved gradients' })).toBeVisible();

  await stage(page).focus();
  await page.keyboard.press('Escape');
  await kinds.getByRole('radio', { name: 'Gradient' }).click();
  await page.getByRole('button', { name: 'Blast', exact: true }).click();
  await page.getByRole('combobox', { name: 'Gradient type' }).selectOption('radial');
  await expect.poll(async () => (await current(page)).background.kind).toBe('radial');

  // The center is dragged on the page.
  const from = await toScreen(page, width / 2, height / 2);
  const to = await toScreen(page, width / 4, height / 4);
  const count = await steps(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await current(page)).background.center.x)
    .toBeCloseTo((width / 4 + bleed) / (width + bleed * 2), 1);
  expect(await steps(page)).toBe(count + 1);

  // The export shows the panel's gradient inside and the page's outside it.
  const [top, bottom, edge] = await exported(page, [
    [width / 2, height * 0.1],
    [width / 2, height * 0.9],
    [width - 1, height - 1],
  ]);
  expect(top![1]).toBeGreaterThan(160);
  expect(bottom![1]).toBeLessThan(60);
  near(edge!, [0xb3, 0x12, 0x1f], 30);
});

test('draws the same gradient on every kind of target, with transparency', async ({ page }) => {
  await createComic(page);
  const { height, bleed } = await page.evaluate(
    () => (window as unknown as FillWin).cbpmStore.project.settings,
  );
  await addShapes(page, [
    { ...shape('el_a', 20, 20, 60, 40), stroke: { color: '#111111', width: 0, dash: [] } },
  ]);

  // Page background, black to red down the whole bleed area.
  await setFill(
    page,
    [{ kind: 'background' }],
    linear([
      [0, '#000000'],
      [1, '#ff0000'],
    ]),
  );
  const red = (y: number) => ((y + bleed) / (height + bleed * 2)) * 255;
  const ys = [3, height / 2, height - 3];
  const column = await exported(
    page,
    ys.map((y) => [2, y]),
  );
  column.forEach((c, i) => near(c, [red(ys[i]!), 0, 0, 255]));
  // With the bleed included it is the same gradient, not a stretched one.
  const withBleed = await page.evaluate(async () => {
    const w = window as unknown as FillWin;
    return (
      await w.cbpmRender(w.cbpmEditor.currentPageId, {
        dpi: 72,
        format: 'png',
        includeBleed: true,
        sample: [
          [0.01, 0.5],
          [0.01, 0.995],
        ],
      })
    ).pixels;
  });
  near(withBleed[0]!, [128, 0, 0, 255]);
  near(withBleed[1]!, [254, 0, 0, 255]);

  // A shape fading from blue to nothing shows the page through its right side.
  await setFill(
    page,
    [{ kind: 'element', id: 'el_a' }],
    linear(
      [
        [0, '#0000ff'],
        [1, '#0000ff00'],
      ],
      0,
    ),
  );
  const row = await exported(page, [
    [20.6, 40],
    [50, 40],
    [79.4, 40],
  ]);
  near(row[0]!, [0, 0, 255], 8);
  near(row[1]!, [red(40) / 2, 0, 128], 8);
  near(row[2]!, [red(40), 0, 2], 8);

  // Hard stops land in the same place on text boxes, balloons and SFX.
  const half = linear(
    [
      [0, '#00ff00'],
      [0.5, '#00ff00'],
      [0.5, '#ff00ff'],
      [1, '#ff00ff'],
    ],
    0,
  );
  await page.evaluate(async () => {
    const model = await import('/src/core/model/index.ts' as string);
    const w = window as unknown as FillWin;
    const at = (y: number) => ({ x: 20, y, width: 80, height: 30 });
    const elements = [
      { ...model.createTextElement(at(80), ''), id: 'el_text' },
      { ...model.createBalloonElement(at(120), '', 'caption'), id: 'el_balloon', tails: [], autoSize: false },
      { ...model.createSfxElement(at(170), 'MMMM', { stretch: true, outlines: [] }), id: 'el_sfx' },
    ];
    w.cbpmStore.dispatch({ type: 'element.add', payload: { pageId: w.cbpmEditor.currentPageId, elements } });
  });
  await setFill(
    page,
    ['el_text', 'el_balloon', 'el_sfx'].map((id) => ({ kind: 'element', id })),
    half,
  );
  const sides = await exported(page, [
    [40, 95],
    [80, 95],
    [40, 135],
    [80, 135],
  ]);
  near(sides[0]!, [0, 255, 0]);
  near(sides[1]!, [255, 0, 255]);
  near(sides[2]!, [0, 255, 0]);
  near(sides[3]!, [255, 0, 255]);

  // A translucent balloon lets the page through without showing the outline's inner half.
  await setFill(
    page,
    [{ kind: 'element', id: 'el_balloon' }],
    linear([
      [0, '#0000ff80'],
      [1, '#0000ff80'],
    ]),
  );
  const [inside, nearEdge] = await exported(
    page,
    [
      [60, 135],
      [60, 120.5],
    ],
    { dpi: 200 },
  );
  near(inside!, [red(135) / 2, 0, 128], 8);
  near(nearEdge!, [red(120.5) / 2, 0, 128], 10);
});

/** The color on screen at a point in page mm. */
async function onScreen(page: Page, x: number, y: number) {
  const p = await toScreen(page, x, y);
  const shot = await page.screenshot({
    clip: { x: Math.round(p.x), y: Math.round(p.y), width: 1, height: 1 },
  });
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  }, shot.toString('base64'));
}

test('fades an image fill along a gradient, on screen and in the export', async ({ page }) => {
  await createComic(page);
  await addShapes(page, [
    {
      ...shape('el_a', 30, 40, 80, 100),
      stroke: { color: '#111111', width: 0, dash: [] },
      actsAsPanel: true,
    },
  ]);

  // A plain blue picture in the library.
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(400, 400);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0000ff';
    ctx.fillRect(0, 0, 400, 400);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  });
  await page.getByRole('button', { name: 'Asset library' }).click();
  const library = page.getByRole('complementary', { name: 'Asset library' });
  await library
    .locator('input[type=file]')
    .setInputFiles({ name: 'Blue.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(library.getByText('Blue').first()).toBeVisible();
  await page.getByRole('button', { name: 'Close asset library' }).click();
  await settle(page);

  // Chosen from the picker's Image tab, then faded from the bottom.
  await clickAt(page, 70, 90);
  await page.getByRole('radiogroup', { name: 'Fill' }).getByRole('radio', { name: 'Image' }).click();
  await page.getByRole('group', { name: 'Images in this project' }).getByRole('button').first().click();
  type Image = { opacity: number; fade?: { stops: { offset: number; alpha: number }[] } };
  const image = async () => ((await current(page)).elements[0] as { fill: { image?: Image } }).fill.image;
  await expect.poll(async () => !!(await image())).toBe(true);
  await page.getByText('Transparency gradient', { exact: true }).click();
  await expect.poll(async () => (await image())!.fade?.stops.length).toBe(2);

  // Fully blue at the top, clear at the bottom, half in the middle.
  const points: [number, number][] = [
    [70, 40.6],
    [70, 90],
    [70, 139.4],
  ];
  const alphas = (await exported(page, points, { transparent: true })).map((p) => p[3]!);
  expect(alphas[0]).toBeGreaterThan(250);
  expect(Math.abs(alphas[1]! - 128)).toBeLessThan(5);
  expect(alphas[2]).toBeLessThan(5);
  // Over the white page that reads as blue mixed with white, on the canvas too.
  const [, middle] = await exported(page, points);
  near(middle!, [127, 127, 255]);
  await stage(page).focus();
  await page.keyboard.press('Escape');
  await expect.poll(async () => Math.abs((await onScreen(page, 50, 90))[0]! - 127)).toBeLessThan(8);
  near(await onScreen(page, 50, 45), [13, 13, 255], 8);

  // The flat opacity multiplies the fade; a stop's opacity edits it.
  await clickAt(page, 70, 90);
  await page
    .getByRole('spinbutton', { name: 'Image opacity' })
    .or(page.getByRole('textbox', { name: 'Image opacity' }))
    .first()
    .fill('0.5');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await image())!.opacity).toBe(0.5);
  const half = await exported(page, points, { transparent: true });
  expect(Math.abs(half[0]![3]! - 127)).toBeLessThan(5);
  expect(Math.abs(half[1]![3]! - 64)).toBeLessThan(5);

  // Presets and reverse.
  await page.getByRole('button', { name: 'Fade from the sides' }).click();
  await expect.poll(async () => (await image())!.fade!.stops.length).toBe(4);
  await page.getByRole('button', { name: 'Fade from the top' }).click();
  await page.getByRole('button', { name: 'Reverse gradient' }).click();
  await expect
    .poll(async () => (await image())!.fade!.stops)
    .toEqual([
      { offset: 0.4, alpha: 1 },
      { offset: 1, alpha: 0 },
    ]);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await image())!.fade!.stops[0]!.alpha).toBe(0);

  // Panels and the page background fade the same way.
  const fill = ((await current(page)).elements[0] as { fill: { image: Image } }).fill;
  const faded = {
    ...fill,
    image: {
      ...fill.image,
      opacity: 1,
      fade: {
        ...linear([]),
        type: undefined,
        stops: [
          { offset: 0, alpha: 0 },
          { offset: 1, alpha: 1 },
        ],
      },
    },
  };
  const panelId = (await current(page)).layout.panels[0]!.id;
  await setFill(page, [{ kind: 'background' }], faded);
  await page.evaluate(() => {
    const w = window as unknown as FillWin;
    w.cbpmStore.dispatch({
      type: 'element.remove',
      payload: { pageId: w.cbpmEditor.currentPageId, ids: ['el_a'] },
    });
  });
  const { height, bleed } = await page.evaluate(
    () => (window as unknown as FillWin).cbpmStore.project.settings,
  );
  const [margin] = await exported(page, [[2, height / 2]], { transparent: true });
  expect(Math.abs(margin![3]! - ((height / 2 + bleed) / (height + bleed * 2)) * 255)).toBeLessThan(5);
  await setFill(page, [{ kind: 'background' }], { type: 'none' });
  await setFill(page, [{ kind: 'panel', id: panelId }], faded);
  const [panelMiddle] = await exported(page, [[70, height / 2]], { transparent: true });
  expect(Math.abs(panelMiddle![3]! - 128)).toBeLessThan(12);
});
