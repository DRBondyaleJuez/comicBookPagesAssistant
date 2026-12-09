import type { Page } from '@playwright/test';
import { createComic, expect, test } from './fixtures';
import { settle, toScreen, type Win } from './canvas-helpers';

type ImagingWin = Win & {
  cbpmStore: Win['cbpmStore'] & {
    project: {
      settings: { width: number; height: number };
      pages: Record<string, { layout: { panels: { id: string; fill: { type: string } }[] } }>;
    };
  };
};

test('WebGL adjustments match the CPU reference', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const core = await import('/src/core/imaging/index.ts' as string);
    const { WebGLAdjuster } = await import('/src/services/imaging/webgl.ts' as string);
    const gpu = WebGLAdjuster.create();
    if (!gpu) return null;
    const W = 40;
    const H = 30;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        data[i] = (x * 37 + y * 11) % 256;
        data[i + 1] = (x * 7 + y * 53) % 256;
        data[i + 2] = (x * 91 + y * 3) % 256;
        data[i + 3] = y < 4 ? 0 : y < 8 ? 120 : 255;
      }
    }
    const bitmap = await createImageBitmap(new ImageData(data, W, H), { premultiplyAlpha: 'none' });
    const cases: [string, Record<string, unknown>][] = [
      ['brightness', { amount: 40 }],
      ['contrast', { amount: 60 }],
      ['contrast', { amount: -50 }],
      ['exposure', { ev: 1.3 }],
      ['saturation', { amount: 70 }],
      ['vibrance', { amount: -60 }],
      ['hue', { shift: 77 }],
      ['temperature', { temperature: 60, tint: -40 }],
      ['colorize', { hue: 200, saturation: 70, strength: 80 }],
      ['grayscale', {}],
      ['invert', {}],
      ['threshold', { level: 120, smooth: 30 }],
      ['posterize', { levels: 5 }],
      ['levels', { black: 30, white: 220, gamma: 1.6 }],
      ['blur', { radius: 2.5 }],
      ['sharpen', { amount: 150, radius: 1.2, threshold: 5 }],
      ['colorToTransparent', { keys: [{ color: '#25b5d8', tolerance: 40, softness: 30 }] }],
      [
        'colorToTransparent',
        {
          keys: [
            { color: '#808080', tolerance: 30, softness: 0 },
            {
              color: '#ff2050',
              tolerance: 25,
              softness: 20,
              mode: 'contiguous',
              seeds: [0.5, 0.5, 0.1, 0.9],
            },
          ],
          despill: 60,
        },
      ],
      ['colorToTransparent', { keys: [{ color: '#25b5d8', tolerance: 50, softness: 10 }], choke: 2 }],
      ['colorToTransparent', { keys: [{ color: '#25b5d8', tolerance: 50, softness: 10 }], choke: -1.5 }],
      ['selectiveColor', { color: '#c81e1e', mode: 'splash', contrast: 40, falloff: 60 }],
      ['selectiveColor', { color: '#2f5fb8', mode: 'mono', amount: 80, hueRange: 60 }],
      ['selectiveColor', { color: '#40c040', mode: 'isolate', isolate: 'black', falloff: 0 }],
      [
        'selectiveColor',
        { color: '#000000', mode: 'isolate', isolate: 'transparent', hueRange: 180, lightness: 40 },
      ],
      ['halftone', { size: 6, angle: 45 }],
      ['halftone', { pattern: 'lines', size: 5, angle: 0, mode: 'color' }],
      ['halftone', { size: 3, angle: 15, mode: 'color' }],
    ];
    const diffs: Record<string, number> = {};
    for (const [type, params] of cases) {
      const stack = [core.createAdjustment(type, params)];
      const cpu = core.applyAdjustments({ width: W, height: H, data }, stack, 1).data as Uint8ClampedArray;
      const gl = (await gpu.renderPixels(bitmap, W, H, stack, 1)) as Uint8ClampedArray;
      let max = 0;
      for (let i = 0; i < cpu.length; i += 4) {
        // Colors of (nearly) transparent pixels don't matter.
        const channels = cpu[i + 3]! >= 32 ? [0, 1, 2, 3] : [3];
        for (const c of channels) max = Math.max(max, Math.abs(cpu[i + c]! - gl[i + c]!));
      }
      diffs[`${type} ${JSON.stringify(params)}`] = max;
    }
    return diffs;
  });
  test.skip(result === null, 'WebGL2 is not available in this browser');
  for (const [name, diff] of Object.entries(result!)) {
    expect(diff, name).toBeLessThanOrEqual(3);
  }
});

/** The color the canvas shows at page mm (x, y). */
async function canvasColor(page: Page, x: number, y: number) {
  const p = await toScreen(page, x, y);
  return page.evaluate((p) => {
    const canvas = document.querySelector<HTMLCanvasElement>('[aria-label="Page canvas"] canvas')!;
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    const d = canvas.getContext('2d')!.getImageData((p.x - r.left) * k, (p.y - r.top) * k, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!] as [number, number, number];
  }, p);
}

/** Drops a 600 × 900 image (a background color, optionally a disc in the middle) at screen point p. */
async function dropTestImage(page: Page, p: { x: number; y: number }, background: string, disc?: string) {
  await page.evaluate(
    async ({ p, background, disc }) => {
      const canvas = new OffscreenCanvas(600, 900);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, 600, 900);
      if (disc) {
        ctx.fillStyle = disc;
        ctx.beginPath();
        ctx.arc(300, 450, 60, 0, Math.PI * 2);
        ctx.fill();
      }
      const file = new File([await canvas.convertToBlob({ type: 'image/png' })], 'Screen.png', {
        type: 'image/png',
      });
      const dt = new DataTransfer();
      dt.items.add(file);
      const el = document.querySelector('[aria-label="Page canvas"]')!;
      const init = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: p.x, clientY: p.y };
      el.dispatchEvent(new DragEvent('dragover', init));
      el.dispatchEvent(new DragEvent('drop', init));
    },
    { p, background, disc },
  );
}

test('adjustments show on the canvas and undo in one step', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const s = await page.evaluate(() => (window as unknown as ImagingWin).cbpmStore.project.settings);
  const at = { x: s.width / 2, y: s.height / 2 };
  const p = await toScreen(page, at.x, at.y);

  // Drop a plain red image on the page's panel.
  await page.evaluate(async (p) => {
    const canvas = new OffscreenCanvas(600, 900);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#d02020';
    ctx.fillRect(0, 0, 600, 900);
    const file = new File([await canvas.convertToBlob({ type: 'image/png' })], 'Red.png', {
      type: 'image/png',
    });
    const dt = new DataTransfer();
    dt.items.add(file);
    const el = document.querySelector('[aria-label="Page canvas"]')!;
    const init = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: p.x, clientY: p.y };
    el.dispatchEvent(new DragEvent('dragover', init));
    el.dispatchEvent(new DragEvent('drop', init));
  }, p);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const w = window as unknown as ImagingWin;
        const panels = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.panels;
        return panels.some((x) => x.fill.type === 'image');
      }),
    )
    .toBe(true);
  await expect
    .poll(async () => {
      const [r, g] = await canvasColor(page, at.x, at.y);
      return r > 180 && g < 80;
    })
    .toBe(true);

  // Black & white plus invert: the red turns into a light gray.
  await page.evaluate(async () => {
    const w = window as unknown as ImagingWin;
    const { createAdjustment } = await import('/src/core/imaging/index.ts' as string);
    const pageId = w.cbpmEditor.currentPageId;
    const panel = w.cbpmStore.project.pages[pageId]!.layout.panels.find((x) => x.fill.type === 'image')!;
    w.cbpmStore.dispatch({
      type: 'image.setAdjustments',
      payload: {
        pageId,
        target: { kind: 'panel', id: panel.id },
        adjustments: [createAdjustment('grayscale'), createAdjustment('invert')],
      },
    });
  });
  await expect
    .poll(async () => {
      const [r, g, b] = await canvasColor(page, at.x, at.y);
      return Math.abs(r - g) <= 3 && Math.abs(g - b) <= 3 && r > 150;
    })
    .toBe(true);

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await canvasColor(page, at.x, at.y))[1]).toBeLessThan(80);
});

test('image editor keys out a picked color, applies in one step and bakes a new asset', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const s = await page.evaluate(() => (window as unknown as ImagingWin).cbpmStore.project.settings);
  const center = { x: s.width / 2, y: s.height / 2 };
  const side = { x: s.width / 2 + 30, y: s.height / 2 };
  const p = await toScreen(page, center.x, center.y);

  // A green screen with a red disc in the middle.
  await dropTestImage(page, p, '#20c040', '#d02020');
  await expect.poll(async () => (await canvasColor(page, side.x, side.y))[1]).toBeGreaterThan(150);

  await page.mouse.click(p.x, p.y);
  await page.getByRole('button', { name: 'Edit image…' }).click();
  const dialog = page.getByRole('dialog', { name: /Edit image/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Add adjustment' }).click();
  await page.getByRole('menuitem', { name: 'Color to transparent' }).click();
  const preview = dialog.getByLabel('Image preview');
  await expect(preview).toBeVisible();
  // Picking stays armed after adding the step: click the green.
  const box = (await preview.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await expect(dialog.getByRole('option', { name: /Key 1: #20c040/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();

  // The green is gone (white paper shows), the red stays.
  await expect
    .poll(async () => {
      const [r, g, b] = await canvasColor(page, side.x, side.y);
      return r > 200 && g > 200 && b > 200;
    })
    .toBe(true);
  expect((await canvasColor(page, center.x, center.y))[0]).toBeGreaterThan(180);
  const label = await page.evaluate(() => {
    const st = (window as unknown as Win).cbpmStore as unknown as {
      history: { entries: { label: string }[]; index: number };
    };
    return st.history.entries[st.history.index - 1]!.label;
  });
  expect(label).toBe('Edit image');

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await canvasColor(page, side.x, side.y))[1]).toBeGreaterThan(150);
  await page.keyboard.press('Control+Shift+z');

  // Bake: a new PNG asset with alpha replaces the use; the original stays.
  await page.getByRole('button', { name: 'Edit image…' }).click();
  await dialog.getByRole('button', { name: 'Bake to new asset' }).click();
  await expect(dialog).toBeHidden();
  const baked = await page.evaluate(() => {
    const w = window as unknown as ImagingWin & {
      cbpmStore: { project: { assets: Record<string, { name: string; hasAlpha: boolean }> } };
    };
    const panel = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.panels.find(
      (x) => x.fill.type === 'image',
    )!;
    const fill = panel.fill as unknown as { image: { assetId: string; adjustments: unknown[] } };
    return {
      count: Object.keys(w.cbpmStore.project.assets).length,
      asset: w.cbpmStore.project.assets[fill.image.assetId],
      adjustments: fill.image.adjustments.length,
    };
  });
  expect(baked).toEqual({
    count: 2,
    asset: expect.objectContaining({ name: 'Screen (edited)', hasAlpha: true }),
    adjustments: 0,
  });
  await expect
    .poll(async () => {
      const [r, g, b] = await canvasColor(page, side.x, side.y);
      return r > 200 && g > 200 && b > 200;
    })
    .toBe(true);
});

test('selective color presets apply from the image editor', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const s = await page.evaluate(() => (window as unknown as ImagingWin).cbpmStore.project.settings);
  const center = { x: s.width / 2, y: s.height / 2 };
  const side = { x: s.width / 2 + 30, y: s.height / 2 };
  const p = await toScreen(page, center.x, center.y);
  await dropTestImage(page, p, '#30a040', '#c81e1e');
  await expect.poll(async () => (await canvasColor(page, side.x, side.y))[1]).toBeGreaterThan(130);

  await page.mouse.click(p.x, p.y);
  await page.getByRole('button', { name: 'Edit image…' }).click();
  const dialog = page.getByRole('dialog', { name: /Edit image/ });
  await dialog.getByRole('button', { name: 'Add adjustment' }).click();
  await page.getByRole('menuitem', { name: 'Selective color' }).click();
  await dialog.getByLabel('Preset').selectOption({ label: 'Noir red' });
  await expect(dialog.getByRole('slider', { name: 'Contrast boost' })).toHaveValue('35');
  await dialog.getByLabel('Mode').selectOption('isolate');
  // Mode-specific settings follow the mode.
  await expect(dialog.getByRole('slider', { name: 'Contrast boost' })).toHaveCount(0);
  await expect(dialog.getByLabel('Other pixels become')).toBeVisible();
  await dialog.getByLabel('Mode').selectOption('splash');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();

  // The green turns gray; the red disc keeps its color.
  await expect
    .poll(async () => {
      const [r, g, b] = await canvasColor(page, side.x, side.y);
      return Math.abs(r - g) <= 3 && Math.abs(g - b) <= 3;
    })
    .toBe(true);
  const [r, g] = await canvasColor(page, center.x, center.y);
  expect(r).toBeGreaterThan(150);
  expect(g).toBeLessThan(80);
});

test('image editor: presets, compare, zoom, reorder, and copy/paste to several images', async ({ page }) => {
  await createComic(page);
  await settle(page);
  const s = await page.evaluate(() => (window as unknown as ImagingWin).cbpmStore.project.settings);
  await page.evaluate((s) => {
    const w = window as unknown as ImagingWin;
    w.cbpmStore.dispatch({
      type: 'layout.split',
      payload: {
        pageId: w.cbpmEditor.currentPageId,
        through: { x: s.width / 2, y: s.height / 2 },
        direction: { x: 1, y: 0 },
      },
    });
  }, s);
  const top = { x: s.width / 2, y: s.height * 0.3 };
  const bottom = { x: s.width / 2, y: s.height * 0.7 };
  await dropTestImage(page, await toScreen(page, top.x, top.y), '#d02020');
  await expect.poll(async () => (await canvasColor(page, top.x, top.y))[0]).toBeGreaterThan(180);
  await dropTestImage(page, await toScreen(page, bottom.x, bottom.y), '#d02020');
  await expect.poll(async () => (await canvasColor(page, bottom.x, bottom.y))[0]).toBeGreaterThan(180);
  // Selecting a panel changes the inspector, which can refit the view: measure screen points now.
  await settle(page);
  const topAt = await toScreen(page, top.x, top.y);
  const bottomAt = await toScreen(page, bottom.x, bottom.y);
  const isGray = async (at: { x: number; y: number }) => {
    const [r, g, b] = await canvasColor(page, at.x, at.y);
    return Math.abs(r - g) <= 3 && Math.abs(g - b) <= 3;
  };

  const selectedPanels = () =>
    page.evaluate(
      () =>
        (window as unknown as { cbpmEditor: { selectedPanelIds: string[] } }).cbpmEditor.selectedPanelIds
          .length,
    );

  // I opens the editor on the selected panel; Esc closes it and keeps the selection.
  // (The last drop selected the bottom panel: clear that so the click below decides.)
  await page.evaluate(() =>
    (
      window as unknown as {
        cbpmEditor: { selectLayout: (s: { panels: string[]; edges: string[] }) => void };
      }
    ).cbpmEditor.selectLayout({ panels: [], edges: [] }),
  );
  await page.mouse.click(topAt.x, topAt.y);
  await expect.poll(selectedPanels).toBe(1);
  const dialog = page.getByRole('dialog', { name: /Edit image/ });
  // Under load the click can still be settling; I is harmless to repeat (the open dialog keeps its keys).
  const pressI = () =>
    expect(async () => {
      await page.keyboard.press('i');
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
  await pressI();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await selectedPanels()).toBe(1);
  await pressI();

  // Live histogram of the preview.
  await expect(dialog.locator('svg[aria-label="Histogram of the edited image"] path')).toHaveCount(4);

  // A built-in preset replaces the stack.
  await dialog.getByRole('tab', { name: 'Presets' }).click();
  await dialog.getByRole('button', { name: 'Apply preset Noir', exact: true }).click();
  const steps = dialog.getByRole('list', { name: 'Adjustments' }).getByRole('group');
  await expect(steps).toHaveText(['Black & white', 'Contrast', 'Levels'].map((t) => new RegExp(t)));

  // Reorder with the keyboard on a step's grip.
  await dialog.getByRole('button', { name: 'Move Levels (arrow keys)' }).focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(steps).toHaveText(['Levels', 'Black & white', 'Contrast'].map((t) => new RegExp(t)));

  // Before/after and zoom.
  await dialog.getByRole('button', { name: 'Compare before and after' }).click();
  const divider = dialog.getByRole('slider', { name: 'Before and after divider' });
  await divider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', '48');
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await expect(dialog.getByRole('button', { name: /^\d+%$/ })).toBeVisible();

  // Save the stack as my own preset, then remove it again.
  await dialog.getByRole('tab', { name: 'Presets' }).click();
  await dialog.getByLabel('Preset name').fill('Test look');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('list', { name: 'My presets' })).toContainText('Test look');
  await dialog.getByRole('button', { name: 'Delete preset Test look' }).click();
  await expect(dialog.getByRole('list', { name: 'My presets' })).toBeHidden();

  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => isGray(top), { timeout: 15000 }).toBe(true);
  expect(await isGray(bottom)).toBe(false);

  // Copy from the canvas menu, then paste onto both panels as one undo step.
  await page.mouse.click(topAt.x, topAt.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy adjustments' }).click();
  await page.evaluate(() => {
    const w = window as unknown as ImagingWin & {
      cbpmEditor: { selectLayout: (s: { panels: string[]; edges: string[] }) => void };
    };
    const panels = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.panels;
    w.cbpmEditor.selectLayout({ panels: panels.map((p) => p.id), edges: [] });
  });
  await page.mouse.click(bottomAt.x, bottomAt.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Paste adjustments to 2 images' }).click();
  await expect.poll(() => isGray(bottom), { timeout: 15000 }).toBe(true);
  const result = await page.evaluate(() => {
    const w = window as unknown as ImagingWin;
    const st = w.cbpmStore as unknown as { history: { entries: { label: string }[]; index: number } };
    const panels = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId]!.layout.panels as unknown as {
      fill: { image: { adjustments: { id: string; type: string }[] } };
    }[];
    return {
      label: st.history.entries[st.history.index - 1]!.label,
      types: panels.map((p) => p.fill.image.adjustments.map((a) => a.type)),
      ids: new Set(panels.flatMap((p) => p.fill.image.adjustments.map((a) => a.id))).size,
    };
  });
  expect(result.label).toBe('Paste adjustments to 2 images');
  expect(result.types).toEqual([
    ['levels', 'grayscale', 'contrast'],
    ['levels', 'grayscale', 'contrast'],
  ]);
  expect(result.ids).toBe(6);
  await page.keyboard.press('Control+z');
  await expect.poll(() => isGray(bottom), { timeout: 15000 }).toBe(false);
});
