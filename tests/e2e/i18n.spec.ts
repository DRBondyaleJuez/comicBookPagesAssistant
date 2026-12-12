import { settle, stage } from './canvas-helpers';
import { createComic, expect, test } from './fixtures';

test('switches to Spanish without reloading and remembers it', async ({ page }) => {
  await createComic(page, { name: 'Midnight', pages: 2 });
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox').fill('idioma');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'App settings' });
  await dialog.getByLabel('Language').selectOption('es');

  await expect(page.getByRole('dialog', { name: 'Ajustes de la aplicación' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('toolbar', { name: 'Herramientas' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Herramientas' })).toBeVisible();
});

test.describe('with a Spanish browser', () => {
  test.use({ locale: 'es-ES' });

  test('starts in Spanish, with command names, errors and decimal commas', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tus cómics' })).toBeVisible();
    await page.getByRole('button', { name: 'Nuevo cómic' }).first().click();
    await page.getByLabel('Título').fill('Medianoche');
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Crear cómic' }).click();
    await expect(page.getByRole('toolbar', { name: 'Herramientas' })).toBeVisible();
    const canvas = page.getByRole('application', { name: 'Lienzo de la página' });
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(400);

    // A core command name, translated in the undo button and announced.
    await canvas.focus();
    await page.keyboard.press('s');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Deshacer: dividir viñeta' })).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId('announcer')).toContainText('Deshecho: Dividir viñeta');

    // The palette finds actions by their Spanish and their English names.
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Paleta de comandos' }).getByRole('combobox');
    await search.fill('ajustar pág');
    await expect(page.getByRole('option', { name: 'Ajustar página' })).toBeVisible();
    await search.fill('fit page');
    await expect(page.getByRole('option', { name: 'Ajustar página' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Fields show a decimal comma and accept it back.
    await page.getByRole('button', { name: 'Ajustes del proyecto' }).click();
    const width = page.getByLabel('Ancho', { exact: true });
    await width.fill('170,5');
    await width.press('Tab');
    await expect(width).toHaveValue(/^170,5/);
  });
});

test('no English is left on the main screens in Spanish', async ({ page }) => {
  await createComic(page);
  await settle(page);
  await stage(page).focus();
  const english = async () =>
    page.evaluate(() => {
      const words =
        /\b(the|and|with|who|where|of|page|pages|layer|layers|settings|draft|story|select|delete|add|show|hide|undo|save|open)\b/i;
      const out: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode;
        if (n.parentElement?.closest('script, style, kbd, code')) continue;
        const t = n.textContent!.trim();
        // File name tokens such as {page} are written like this in every language.
        if (words.test(t) && !t.startsWith('{') && !/^(Comic Book Panel Manager|Test comic)$/.test(t))
          out.push(t);
      }
      for (const el of document.querySelectorAll('[aria-label], [placeholder], [title]'))
        for (const a of ['aria-label', 'placeholder', 'title']) {
          const t = el.getAttribute(a);
          if (t && words.test(t)) out.push(`${a}: ${t}`);
        }
      return [...new Set(out)];
    });
  await page.evaluate(() => localStorage.setItem('cbpm.locale', 'es'));
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Herramientas' })).toBeVisible();
  expect(await english(), 'editor').toEqual([]);
  for (const name of ['Capas', 'Historial']) {
    await page.getByRole('tab', { name, exact: true }).click();
    expect(await english(), name).toEqual([]);
  }
  await page.keyboard.press('Shift+?');
  expect(await english(), 'shortcuts').toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  expect(await english(), 'palette').toEqual([]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+e');
  expect(await english(), 'export').toEqual([]);
});
