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
    const cases: [string, Record<string, number>][] = [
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
    ];
    const diffs: Record<string, number> = {};
    for (const [type, params] of cases) {
      const stack = [core.createAdjustment(type, params)];
      const cpu = core.applyAdjustments({ width: W, height: H, data }, stack, 1).data as Uint8ClampedArray;
      const gl = gpu.renderPixels(bitmap, W, H, stack, 1) as Uint8ClampedArray;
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
