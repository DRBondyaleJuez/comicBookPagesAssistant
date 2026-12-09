import { expect, test } from './fixtures';

test('a .cbpm file the app is launched with opens as a project', async ({ page }) => {
  // Stand in for the browser's launch queue (file handlers of the installed app).
  await page.addInitScript(() => {
    const w = window as unknown as { launchConsumer?: (p: unknown) => void };
    // Edge has a real (read-only) launchQueue, so replace the property itself.
    Object.defineProperty(window, 'launchQueue', {
      configurable: true,
      value: { setConsumer: (fn: (p: unknown) => void) => (w.launchConsumer = fn) },
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your comics' })).toBeVisible();

  await page.evaluate(async () => {
    const { createProject } = await import('/src/core/model/index.ts' as string);
    const { writeCbpm } = await import('/src/services/files/index.ts' as string);
    const project = createProject({ name: 'Launched comic', chapters: 1, pagesPerChapter: 3 });
    const { blob } = await writeCbpm(project, { kind: 'project' }, async () => undefined);
    const file = new File([blob], 'Launched comic.cbpm');
    const w = window as unknown as { launchConsumer: (p: unknown) => void };
    w.launchConsumer({ files: [{ getFile: async () => file }] });
  });

  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(page.getByText('Opened “Launched comic”')).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { cbpmStore: { project: { name: string } } }).cbpmStore.project.name,
    ),
  ).toBe('Launched comic');
});
