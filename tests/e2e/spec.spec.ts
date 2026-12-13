import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { settle, stage } from './canvas-helpers';
import { createComic, expect, test } from './fixtures';

const SPEC = {
  rows: [
    {
      height: 2,
      panels: [
        {
          description: 'The harbour at night, rain.',
          balloons: [{ kind: 'caption', text: 'Midnight.', position: 'top-left' }],
        },
      ],
    },
    { panels: [{ width: 2, description: 'Ana turns.' }, { balloons: [{ kind: 'sfx', text: 'CLICK' }] }] },
  ],
};

type Win = {
  cbpmStore: {
    project: { pages: Record<string, { layout: { panels: { notes: string }[] }; elements: unknown[] }> };
  };
  cbpmEditor: { currentPageId: string };
};

const pageState = (page: Page) =>
  page.evaluate(() => {
    const { cbpmStore, cbpmEditor } = window as unknown as Win;
    const p = cbpmStore.project.pages[cbpmEditor.currentPageId]!;
    return {
      notes: p.layout.panels.map((panel) => panel.notes).sort(),
      elements: p.elements.length,
    };
  });

test('a page spec is previewed, applied as one step and written back', async ({ page }) => {
  await createComic(page);
  const before = await pageState(page);

  await page.getByRole('button', { name: 'Lettering tools' }).click();
  await page.getByRole('menuitem', { name: 'Paste page spec…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Page spec' });
  const box = dialog.getByLabel('Spec (JSON)');
  const apply = dialog.getByRole('button', { name: /^Apply to page/ });
  await expect(apply).toBeDisabled();

  await box.fill('{ "rows": [');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await box.fill('{ "template": "no-such-template" }');
  await expect(dialog.getByRole('alert')).toContainText('no-such-template');
  await expect(apply).toBeDisabled();

  await box.fill(JSON.stringify(SPEC));
  await expect(dialog.getByRole('img', { name: 'Preview: 3 panels' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  expect((await new AxeBuilder({ page }).include('dialog[open]').analyze()).violations).toEqual([]);
  expect(await pageState(page)).toEqual(before);

  await apply.click();
  await expect(dialog).toBeHidden();
  await settle(page);
  expect(await pageState(page)).toEqual({
    notes: ['', 'Ana turns.', 'The harbour at night, rain.'],
    elements: 2,
  });

  await page.getByRole('button', { name: 'Lettering tools' }).click();
  await page.getByRole('menuitem', { name: 'Paste page spec…' }).click();
  await dialog.getByRole('button', { name: 'Write this page as a spec' }).click();
  await expect(box).toHaveValue(/The harbour at night, rain\./);
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+z');
  expect(await pageState(page)).toEqual(before);
});

test('a panel description is edited in the inspector', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await stage(page).click();
  const field = page.getByLabel('Description', { exact: true });
  await field.fill('A quiet street.');
  await field.blur();
  expect((await pageState(page)).notes).toContain('A quiet street.');
});
