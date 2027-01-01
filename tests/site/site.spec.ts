import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

test('the built site works from its folder, installed and offline', async ({ page, context, baseURL }) => {
  const missing: string[] = [];
  page.on('response', (r) => r.status() >= 400 && missing.push(r.url()));
  const base = new URL(baseURL!).pathname;

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Your comics' })).toBeVisible();

  // The installed app opens, and stays, in that folder.
  const manifestUrl = await page.evaluate(
    () => document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href,
  );
  const manifest = (await (await page.request.get(manifestUrl)).json()) as {
    start_url: string;
    scope: string;
    icons: { src: string }[];
    file_handlers: { action: string }[];
  };
  expect([manifest.start_url, manifest.scope, manifest.file_handlers[0]!.action]).toEqual([base, base, base]);
  for (const { src } of manifest.icons)
    expect((await page.request.get(new URL(src, manifestUrl).href)).status(), src).toBe(200);

  // The service worker looks after that folder, and has everything it needs to work alone.
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe(base);
  await expect(page.getByText('The app is ready to work offline.')).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  // Really offline: only what was stored answers.
  expect(
    await page.evaluate(() =>
      fetch('not-stored.json').then(
        () => true,
        () => false,
      ),
    ),
  ).toBe(false);
  await page.getByRole('button', { name: 'About' }).click();
  await expect(page.getByTestId('app-version')).toHaveText(`Version ${version}`);
  const licenses = await page
    .getByRole('link', { name: 'Licenses of the parts it uses' })
    .getAttribute('href');
  expect(await page.evaluate(async (url) => (await fetch(url!)).text(), licenses)).toContain('@fontsource');
  await page.keyboard.press('Escape');

  // Workers and fonts come from the folder too: make a comic and draw its first page.
  await page.evaluate(() => localStorage.setItem('cbpm.tour.done', '1'));
  await page.getByRole('button', { name: 'Sample comic', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save a copy as .cbpm…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('tab', { name: /download/i }).click();
  await dialog.getByRole('button', { name: /^Export \d+ pages$/ }).click();
  expect((await file).suggestedFilename()).toMatch(/\.cbpm$/);
  expect(missing).toEqual([]);
});
