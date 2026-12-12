import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { addShapes, elements, selection, settle, stage, type Win } from './canvas-helpers';
import { createComic, expect, test } from './fixtures';

/** Serious and critical problems, as short lines that say where they are. */
async function problems(page: Page) {
  // Colors are measured after fades and theme transitions end.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(250);
  const { violations } = await new AxeBuilder({ page })
    // Page rows and storyboard cards have a spoken name ("Page 4, Idea") shorter than everything
    // drawn on them; this rule wants the whole text of the card in the name.
    .disableRules(['label-content-name-mismatch'])
    .analyze();
  return violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} — ${n.any[0]?.message ?? v.help}`));
}

const setTheme = (page: Page, theme: string) =>
  page.addInitScript((t) => localStorage.setItem('cbpm.theme', t), theme);

const announcer = (page: Page) => page.getByTestId('announcer');

const layout = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Win & {
      cbpmEditor: { selectedPanelIds: string[]; selectedEdgeIds: string[] };
    };
    const p = w.cbpmStore.project.pages[w.cbpmEditor.currentPageId] as unknown as {
      layout: { panels: unknown[]; nodes: unknown[]; edges: { id: string }[] };
    };
    return {
      panels: p.layout.panels.length,
      edges: p.layout.edges.length,
      nodes: JSON.stringify(p.layout.nodes),
      selectedPanels: w.cbpmEditor.selectedPanelIds.length,
      selectedEdges: w.cbpmEditor.selectedEdgeIds.length,
    };
  });

for (const theme of ['dark', 'light', 'contrast']) {
  test(`axe finds no serious problems (${theme} theme)`, async ({ page }) => {
    test.slow();
    await setTheme(page, theme);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Your comics' })).toBeVisible();
    expect.soft(await problems(page), 'home').toEqual([]);

    await page.getByRole('button', { name: 'App settings' }).click();
    expect.soft(await problems(page), 'app settings').toEqual([]);
    await page.keyboard.press('Escape');

    await createComic(page);
    await addShapes(page);
    expect.soft(await problems(page), 'editor').toEqual([]);

    await stage(page).focus();
    await page.keyboard.press('Control+a');
    expect.soft(await problems(page), 'editor with a selection').toEqual([]);

    for (const tab of ['Panel', 'Layers', 'History']) {
      const t = page.getByRole('tab', { name: tab, exact: true });
      if (await t.count()) {
        await t.click();
        expect.soft(await problems(page), `${tab} tab`).toEqual([]);
      }
    }

    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
    expect.soft(await problems(page), 'command palette').toEqual([]);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Export', exact: true }).click();
    expect.soft(await problems(page), 'export').toEqual([]);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Project settings' }).click();
    expect.soft(await problems(page), 'project settings').toEqual([]);
    await page.keyboard.press('Escape');

    await page
      .getByRole('button', { name: /storyboard/i })
      .first()
      .click();
    expect.soft(await problems(page), 'storyboard').toEqual([]);
  });
}

test('lays out a page with the keyboard alone', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await stage(page).focus();

  // Split: S, arrows show the pointer, Enter cuts; Tab turns the cut vertical.
  await page.keyboard.press('s');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('keyboard-pointer')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await layout(page)).panels).toBe(2);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await layout(page)).panels).toBe(3);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('keyboard-pointer')).toBeHidden();

  // Tab goes through the panels, then the dividers; arrows move a divider in one undo step.
  await page.keyboard.press('v');
  await page.keyboard.press('Tab');
  await expect(announcer(page)).toContainText('Panel 1 selected, 1 of 5');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(announcer(page)).toContainText('Divider 1 selected, 4 of 5');
  const before = await layout(page);
  expect(before).toMatchObject({ selectedPanels: 0, selectedEdges: 1 });
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  expect((await layout(page)).nodes).not.toBe(before.nodes);
  await page.keyboard.press('Control+z');
  expect((await layout(page)).nodes).toBe(before.nodes);
  await expect(announcer(page)).toContainText('Undone: Move divider');

  // Past the last one, Tab leaves the canvas.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(stage(page)).not.toBeFocused();
});

test('draws, letters and moves with the keyboard pointer', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await stage(page).focus();

  // A rectangle dragged out: Space holds, arrows drag, Space lets go.
  await page.keyboard.press('r');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Space');
  await expect.poll(async () => (await elements(page)).length).toBe(1);
  const [rect] = await elements(page);
  expect(rect!.type).toBe('shape');
  expect(rect!.width).toBeCloseTo(30, 0);
  expect(rect!.height).toBeCloseTo(20, 0);

  // A polygon: each Enter places a corner.
  await page.keyboard.press('Escape');
  await page.keyboard.press('y');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Space');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await elements(page)).length).toBe(2);

  // A balloon: Enter places it and typing starts.
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hi!');
  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await elements(page)).map((e) => (e as unknown as { text?: string }).text))
    .toContain('Hi!');

  // The next Tab selects something else, and the arrows nudge it.
  await stage(page).focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await page.keyboard.press('Shift+Tab');
  await expect.poll(async () => (await selection(page)).length).toBe(1);
  const id = (await selection(page))[0]!;
  const x = (await elements(page)).find((e) => e.id === id)!.x;
  await page.keyboard.press('ArrowRight');
  expect((await elements(page)).find((e) => e.id === id)!.x).toBeCloseTo(x + 1, 3);
});

test('announces saves, and the menu key opens the selection menu', async ({ page }) => {
  await createComic(page);
  await addShapes(page);
  await expect(announcer(page)).toContainText('Saved');
  await stage(page).focus();
  await page.keyboard.press('Shift+Tab');
  const selected = await selection(page);
  expect(selected).toHaveLength(1);
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'Canvas actions' })).toBeVisible();
  expect(await selection(page)).toEqual(selected);
});
