import { createComic, expect, test } from './fixtures';
import { elements, settle } from './canvas-helpers';

type Lettered = { type: string; text?: string; kind?: string; speaker?: string };

const SCRIPT = `PAGE 1
PANEL 1: A rooftop at night.
CAPTION: Meanwhile, downtown…
MAYA (WHISPER): Did you hear that?
LEO: Hear what? It's just the rain.
PANEL 2
SFX: KRAK
LEO (SHOUT): Look out!`;

test('imports a script as balloons, counts words and finds and replaces text', async ({ page }) => {
  await createComic(page, { chapters: 1, pages: 2 });
  await settle(page);

  // Import the script onto the first page.
  await page.getByRole('button', { name: 'Lettering tools' }).click();
  await page.getByRole('menuitem', { name: 'Import script…' }).click();
  await page.getByLabel('Script', { exact: true }).fill(SCRIPT);
  const preview = page.getByRole('list', { name: 'Import preview' });
  await expect(preview).toContainText('Script page 1 → page 1');
  await expect(preview).toContainText('3 balloons, 1 caption, 1 SFX in 2 panels');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Imported 1 page (5 items)')).toBeVisible();

  const placed = (await elements(page)) as Lettered[];
  expect(placed.map((e) => (e.type === 'balloon' ? `${e.kind}:${e.speaker ?? ''}` : e.type))).toEqual([
    'caption:',
    'whisper:MAYA',
    'speech:LEO',
    'shout:LEO',
    'sfx',
  ]);

  // Word counts in the Page tab, with the lettering in reading order.
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Page' }).click();
  await expect(page.getByText('14 words on this page')).toBeVisible();
  const order = page.getByRole('list', { name: 'Lettering reading order' });
  await expect(order.getByRole('listitem')).toHaveCount(4);
  await expect(order.getByRole('listitem').first()).toContainText('Meanwhile, downtown…');

  // Moving a balloon later in the reading order is undoable.
  await order.getByRole('button', { name: 'Read 1 later' }).click();
  await expect(order.getByRole('listitem').nth(1)).toContainText('Meanwhile, downtown…');
  await page.getByRole('button', { name: 'Back to automatic reading order' }).click();
  await expect(order.getByRole('listitem').first()).toContainText('Meanwhile, downtown…');

  // Find and replace across the comic.
  await page.keyboard.press('Control+f');
  await page.getByLabel('Find', { exact: true }).fill('rain');
  await expect(page.getByText('1 match', { exact: true })).toBeVisible();
  await page.getByLabel('Replace with').fill('snow');
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect(page.getByText('Replaced 1 match')).toBeVisible();
  const after = (await elements(page)) as Lettered[];
  expect(after.find((e) => e.speaker === 'LEO' && e.kind === 'speech')?.text).toBe(
    "Hear what? It's just the snow.",
  );
});
