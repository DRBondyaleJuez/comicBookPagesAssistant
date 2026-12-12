/**
 * Performance check on a generated 300-page project with 2,000 images.
 * Slow (it draws and stores 2,000 images first), so it runs only with
 * PERF=1: `npm run perf`.
 */
import { expect, test } from './fixtures';
import { settle, stage, toScreen } from './canvas-helpers';

test.skip(!process.env.PERF, 'Set PERF=1 to run the performance check');
test.setTimeout(10 * 60 * 1000);

type PerfWin = {
  cbpmPerf: { generate(options?: { pages?: number; images?: number }): Promise<string> };
  cbpmEditor: { currentPageId: string; openPage(id: string): void };
  cbpmStore: { project: { chapters: { pageIds: string[] }[] } };
  cbpmPanels: (pageId: string) => { id: string; polygon: { x: number; y: number }[] }[];
  cbpmRenderer: {
    drawStats: Record<
      'content' | 'overlays',
      { reset(): void; mean: number; max: number; count: number; percentile(p: number): number }
    >;
    perfInfo(): { images: { images: number; bytes: number; evicted: number } | null };
  };
};

interface Measure {
  frames: number;
  frameP95: number;
  drawMean: number;
  drawP95: number;
  drawMax: number;
  frameMax: number;
}

/** Records animation frame intervals and canvas draw times while `act` runs. */
async function measure(page: import('@playwright/test').Page, act: () => Promise<void>): Promise<Measure> {
  await page.evaluate(() => {
    const w = window as unknown as PerfWin & { __frames: number[]; __raf: number };
    w.cbpmRenderer.drawStats.content.reset();
    w.__frames = [];
    let last = performance.now();
    const tick = (now: number) => {
      w.__frames.push(now - last);
      last = now;
      w.__raf = requestAnimationFrame(tick);
    };
    w.__raf = requestAnimationFrame(tick);
  });
  await act();
  return page.evaluate(() => {
    const w = window as unknown as PerfWin & { __frames: number[]; __raf: number };
    cancelAnimationFrame(w.__raf);
    const frames = w.__frames.slice(1).sort((a, b) => a - b);
    const draw = w.cbpmRenderer.drawStats.content;
    return {
      frames: frames.length,
      frameP95: frames[Math.floor(frames.length * 0.95)] ?? 0,
      frameMax: frames.at(-1) ?? 0,
      drawMean: draw.mean,
      drawP95: draw.percentile(0.95),
      drawMax: draw.max,
    };
  });
}

test('a 300-page project with 2,000 images stays under 16 ms per frame', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('cbpm.tour.done', '1'));
  const t0 = Date.now();
  // PERF_QUICK=1: a small project, to check the test itself.
  const id = await page.evaluate(
    (quick) =>
      (window as unknown as PerfWin).cbpmPerf.generate(quick ? { pages: 40, images: 200 } : undefined),
    !!process.env.PERF_QUICK,
  );
  const generateSeconds = (Date.now() - t0) / 1000;

  const t1 = Date.now();
  await page.goto(`/#/project/${id}`);
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await settle(page);
  const openSeconds = (Date.now() - t1) / 1000;
  await page.waitForTimeout(1500);

  // Drag the divider under the first panel: the layout and every panel image redraw on each move.
  const panels = await page.evaluate(() => {
    const w = window as unknown as PerfWin;
    return w.cbpmPanels(w.cbpmEditor.currentPageId).map((p) => {
      const xs = p.polygon.map((q) => q.x);
      const ys = p.polygon.map((q) => q.y);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
  });
  const first = panels[0]!;
  const below = panels
    .filter((p) => p.y0 > first.y1 - 0.01 && p.x0 < first.x1 && p.x1 > first.x0)
    .sort((a, b) => a.y0 - b.y0)[0]!;
  const from = await toScreen(page, (first.x0 + first.x1) / 2, (first.y1 + below.y0) / 2);
  const drag = await measure(page, async () => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 60; i++) await page.mouse.move(from.x, from.y + Math.sin(i / 6) * 40);
    await page.mouse.up();
  });
  const moved = await page.evaluate(
    () =>
      (window as unknown as { cbpmStore: { history: { entries: { label: string }[] } } }).cbpmStore.history
        .entries,
  );

  // Pan with the scroll wheel.
  const box = (await stage(page).boundingBox())!;
  const pan = await measure(page, async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 40; i++) await page.mouse.wheel(0, i < 20 ? 30 : -30);
  });

  // Flip through 30 pages.
  const t2 = Date.now();
  for (let i = 1; i <= 30; i++) {
    await page.evaluate((n) => {
      const w = window as unknown as PerfWin;
      w.cbpmEditor.openPage(w.cbpmStore.project.chapters.flatMap((c) => c.pageIds)[n * 7]!);
    }, i);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
  await settle(page);
  const flipMs = (Date.now() - t2) / 30;
  const images = await page.evaluate(() => (window as unknown as PerfWin).cbpmRenderer.perfInfo().images);

  // A slider in the inspector: one change per frame for three seconds, saved along the way.
  // Copying the document into storage blocks the page, so the time it takes is what counts.
  await page.evaluate(() => {
    const w = window as unknown as { __copies: number[] };
    w.__copies = [];
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      const t = performance.now();
      const request = put.apply(this, args);
      w.__copies.push(performance.now() - t);
      return request;
    };
  });
  const sliderFrames = await measure(page, () =>
    page.evaluate(async () => {
      const w = window as unknown as PerfWin & {
        cbpm: { setGutter(input: { pageId: string; gutter: number }): Promise<unknown> };
      };
      const pageId = w.cbpmEditor.currentPageId;
      for (let i = 0; i < 180; i++) {
        await w.cbpm.setGutter({ pageId, gutter: 3 + Math.sin(i / 10) });
        await new Promise((r) => requestAnimationFrame(r));
      }
    }),
  );

  const slider = await page.evaluate((frames) => {
    const copies = (window as unknown as { __copies: number[] }).__copies;
    return { ...frames, copies: copies.length, blockedMs: copies.reduce((a, b) => a + b, 0) };
  }, sliderFrames);

  // Storage, called directly: the median of five runs each.
  const storage = await page.evaluate(async (projectId) => {
    const path = '/src/services/storage/index.ts';
    const { ProjectRepository, getDatabase } = (await import(path)) as typeof import('@services/storage');
    const repo = new ProjectRepository(getDatabase());
    const { project } = (await repo.load(projectId))!;
    const time = async (act: () => Promise<unknown>) => {
      const runs: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t = performance.now();
        await act();
        runs.push(performance.now() - t);
      }
      return runs.sort((a, b) => a - b)[2]!;
    };
    return {
      megabytes: JSON.stringify(project).length / 1e6,
      listMs: await time(() => repo.list()),
      loadMs: await time(() => repo.load(projectId)),
      recoveryCopyMs: await time(() => repo.savePending(project)),
      saveMs: await time(() => repo.save(project)),
    };
  }, id);

  const report = {
    history: moved.map((e) => e.label),
    generateSeconds,
    openSeconds,
    drag,
    pan,
    flipMs,
    slider,
    storage,
    images,
  };
  console.log(JSON.stringify(report, null, 2));
  await test
    .info()
    .attach('perf.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });

  expect(drag.drawP95).toBeLessThan(16);
  expect(pan.drawP95).toBeLessThan(16);
  // Saving must not hold up editing: at most a fifth of those three seconds.
  expect(slider.blockedMs).toBeLessThan(600);
});
