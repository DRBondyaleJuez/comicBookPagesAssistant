import { expect, test } from './fixtures';
import { settle } from './canvas-helpers';

type HistoryWin = {
  cbpmStore: {
    project: { id: string; name: string; chapters: { id: string; pageIds: string[] }[] };
    dispatch: (command: { type: string; payload: unknown }, options?: { source?: string }) => unknown;
  };
};

const pageTotal = (page: import('@playwright/test').Page) =>
  page.evaluate(() =>
    (window as unknown as HistoryWin).cbpmStore.project.chapters.reduce((n, c) => n + c.pageIds.length, 0),
  );

async function openSample(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('cbpm.tour.done', '1'));
  await page.getByRole('button', { name: 'Sample comic', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await settle(page);
}

test('history lists changes by source, jumps back, and versions save, preview and restore', async ({
  page,
}) => {
  await openSample(page);
  await page.evaluate(() => {
    const s = (window as unknown as HistoryWin).cbpmStore;
    s.dispatch({ type: 'page.add', payload: { chapterId: s.project.chapters[0]!.id } });
    s.dispatch({ type: 'project.rename', payload: { name: 'Renamed by agent' } }, { source: 'agent' });
  });
  await page.getByRole('tab', { name: 'History' }).click();

  const steps = page.getByRole('list', { name: 'Undo history' });
  await expect(steps.getByRole('button')).toHaveText([/Rename project/, /Add page/, /Opened/]);
  await expect(steps.getByRole('button', { name: /Rename project/ }).getByLabel('Agent')).toBeVisible();

  // An agent starting to work takes a version first.
  const versions = page.getByRole('list', { name: 'Saved versions' });
  await expect(versions.getByText('Before agent changes')).toBeVisible();

  // Jump back two steps, then forward one.
  await steps.getByRole('button', { name: /Opened/ }).click();
  expect(await pageTotal(page)).toBe(6);
  await steps.getByRole('button', { name: /Add page/ }).click();
  expect(await pageTotal(page)).toBe(7);
  await expect(steps.getByRole('button', { name: /Add page/ })).toHaveAttribute('aria-current', 'step');

  // A named version.
  await page.getByRole('button', { name: 'Save version…' }).click();
  await page.getByLabel('Version name').fill('Seven pages');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(versions.getByText('Seven pages')).toBeVisible();

  // Change things, then preview and restore the version.
  await page.evaluate(() => {
    const s = (window as unknown as HistoryWin).cbpmStore;
    s.dispatch({ type: 'page.remove', payload: { pageIds: s.project.chapters[0]!.pageIds.slice(0, 2) } });
  });
  expect(await pageTotal(page)).toBe(5);
  await page.getByRole('button', { name: 'Preview Seven pages' }).first().click();
  const preview = page.getByRole('dialog', { name: 'Version: Seven pages' });
  await expect(
    preview.getByRole('list', { name: 'Pages in this version' }).getByRole('listitem'),
  ).toHaveCount(7);
  await preview.getByRole('button', { name: 'Restore this version' }).click();
  await expect(preview).toBeHidden();
  expect(await pageTotal(page)).toBe(7);
  await expect(steps.getByRole('button').first()).toHaveText(/Restore version “Seven pages”/);
  await expect(versions.getByText(/Before restoring/)).toBeVisible();

  // Restoring is one undo step.
  await page.keyboard.press('Control+z');
  expect(await pageTotal(page)).toBe(5);
});

test('unsaved changes from a crash are offered back, and a plain reload just keeps them', async ({
  page,
}) => {
  // A crash fires no pagehide, so it leaves no "left normally" mark: drop the mark the reload leaves.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('cbpm-test-crash')) return;
    sessionStorage.removeItem('cbpm-test-crash');
    for (const key of Object.keys(localStorage))
      if (key.startsWith('cbpm.cleanExit.')) localStorage.removeItem(key);
  });
  await openSample(page);
  // Simulate a crash: a pending copy newer than the full save.
  await page.waitForTimeout(1500);
  await page.evaluate(async () => {
    const p = structuredClone((window as unknown as HistoryWin).cbpmStore.project) as Record<string, unknown>;
    p.name = 'Unsaved edit';
    p.updatedAt = new Date(Date.now() + 60_000).toISOString();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('comic-book-panel-manager');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('pending', 'readwrite');
        tx.objectStore('pending').put({ id: p.id, savedAt: new Date().toISOString(), project: p });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
  await page.evaluate(() => sessionStorage.setItem('cbpm-test-crash', '1'));
  await page.reload();
  const prompt = page.getByRole('dialog', { name: 'Recover unsaved changes?' });
  await expect(prompt).toContainText('Unsaved edit');

  // Open the saved copy; the unsaved one is kept as a version.
  await prompt.getByRole('button', { name: 'Open the saved copy' }).click();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as HistoryWin).cbpmStore.project.name)).not.toBe(
    'Unsaved edit',
  );
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(
    page.getByRole('list', { name: 'Saved versions' }).getByText('Discarded unsaved changes'),
  ).toBeVisible();

  // It doesn't ask again.
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(prompt).toBeHidden();

  // An edit right before a normal reload comes back without a question.
  await page.evaluate(() =>
    (window as unknown as HistoryWin).cbpmStore.dispatch({
      type: 'project.rename',
      payload: { name: 'Quick edit' },
    }),
  );
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
  await expect(prompt).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as HistoryWin).cbpmStore.project.name)).toBe(
    'Quick edit',
  );
});
