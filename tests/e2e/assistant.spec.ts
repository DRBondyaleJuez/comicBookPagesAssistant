/** The in-app assistant: the real assistant program, with a stand-in for the Claude API. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { buildTool } from '../unit/tools/build';
import { mockClaude } from '../unit/tools/mockClaude';
import { type Win } from './canvas-helpers';
import { createComic, expect, test } from './fixtures';

// Both tests use the ports the app looks at.
test.describe.configure({ mode: 'serial' });

let dir: string;
let program: string;

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cbpm-assistant-'));
  program = await buildTool('mcp-server', dir);
});
test.afterAll(() => rm(dir, { recursive: true, force: true }));

/** Starts the program and reads the code it prints last. */
async function startAssistant(url: string) {
  const child: ChildProcess = spawn(process.execPath, [program, '--assistant'], {
    cwd: dir,
    env: { ...process.env, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'test' },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream?.on('data', (d: Buffer) => (output += String(d)));
  const code = () => output.match(/[A-Z0-9]{4}-[A-Z0-9]{4}/g)?.at(-1);
  await expect.poll(code).toBeTruthy();
  return { code: () => code()!, stop: () => child.kill() };
}

const pageState = (page: Page) =>
  page.evaluate(() => {
    const { cbpmStore, cbpmEditor } = window as unknown as Win;
    const pageId = cbpmEditor.currentPageId;
    const p = cbpmStore.project.pages[pageId] as unknown as {
      layout: { panels: { id: string }[] };
      elements: unknown[];
      notes: string;
    };
    return { pageId, panels: p.layout.panels.length, elements: p.elements.length, notes: p.notes };
  });

const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).include('aside.assistant').analyze()).violations).toEqual([]);

test('the assistant lays out a page, and everything it did can be undone', async ({ page }) => {
  const claude = await mockClaude();
  const assistant = await startAssistant(claude.url);
  try {
    await createComic(page);
    // Off until it is turned on, and it says what that means.
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await expect(panel).toContainText('sent to the Claude API');
    await axe(page);
    await panel.getByRole('button', { name: 'Turn on the assistant' }).click();
    const code = panel.getByLabel('Code from the terminal');
    await code.fill('AAAA-AAAA');
    await panel.getByRole('button', { name: 'Connect' }).click();
    await expect(panel).toContainText('not the code');
    await axe(page);
    await code.fill(assistant.code().toLowerCase());
    await code.press('Enter');
    const message = panel.getByLabel('Message to the assistant');
    await expect(message).toBeVisible();
    await expect(panel).toContainText('go to the Claude API, on your account');
    await axe(page);

    const start = await pageState(page);
    const { pageId } = start;
    claude.replies.push(
      {
        blocks: [
          { note: 'Three panels, with the door last.' },
          {
            tool: 'apply_page_spec',
            input: {
              pageId,
              spec: { rows: [{ panels: [{}, {}] }, { panels: [{ balloons: [{ text: 'Who’s there?' }] }] }] },
            },
          },
          { tool: 'render_page_preview', input: { pageId, dpi: 600 } },
        ],
      },
      { blocks: [{ text: 'The page has three panels now.' }] },
    );
    await message.fill('Three panels, ending on the door');
    await message.press('Enter');
    await expect(panel).toContainText('The page has three panels now.');
    await expect(panel).toContainText('Three panels, with the door last.');
    const chip = panel.getByTestId('assistant-change');
    await expect(chip).toHaveText(/Made page 1 with 3 panels\s*Page 1/);
    expect(await pageState(page)).toMatchObject({ panels: 3, elements: 1 });

    // It was told about the page on screen, and saw the result at a sensible size.
    const [first, second] = claude.requests;
    expect(first!.messages[0]!.content[0]!.text).toContain(pageId);
    const results = second!.messages.at(-1)!.content as unknown as {
      content: { type: string; text?: string }[];
    }[];
    expect(results[1]!.content[0]!.type).toBe('image');
    const [width, height] = results[1]!.content[1]!.text!.match(/\d+/g)!.map(Number);
    expect(Math.max(width!, height!)).toBeLessThanOrEqual(1600);

    // The line in the chat shows the change on the page again.
    await expect(page.getByTestId('agent-highlight')).toBeHidden({ timeout: 6000 });
    await chip.click();
    await expect(page.getByTestId('agent-highlight')).toBeVisible();

    // Stop leaves what was done.
    claude.replies.push(
      { blocks: [{ tool: 'set_page_notes', input: { pageId, notes: 'Dusk' } }] },
      { blocks: [{ text: 'And then ' }], wait: true },
    );
    await message.fill('Note that it is dusk');
    await panel.getByRole('button', { name: 'Send' }).click();
    await expect(panel).toContainText('And then');
    await panel.getByRole('button', { name: 'Stop' }).click();
    await expect(panel).toContainText('Stopped.');
    expect((await pageState(page)).notes).toBe('Dusk');
    await axe(page);

    // The person's own change is mentioned before it goes too.
    await page.evaluate(() => {
      const { cbpmStore, cbpmEditor } = window as unknown as Win;
      cbpmStore.dispatch({
        type: 'page.setTitle',
        payload: { pageId: cbpmEditor.currentPageId, title: 'Mine' },
      });
    });
    await expect(panel).toContainText('2 changes');
    await panel.getByRole('button', { name: 'Undo all assistant changes' }).click();
    await page.getByRole('button', { name: 'Undo both' }).click();
    expect(await pageState(page)).toEqual(start);
    await expect(panel).toContainText('You undid all its changes.');
    await page.evaluate(() => (window as unknown as { cbpmStore: { undo(): void } }).cbpmStore.undo());
    expect(await pageState(page)).toMatchObject({ panels: 3, notes: 'Dusk' });

    // It says who did what, and a reload comes back by itself with a new chat.
    await panel.getByRole('button', { name: 'Close assistant' }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByLabel('Assistant', { exact: true }).first()).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
    await expect(message).toBeVisible();
    await expect(chip).toHaveCount(0);

    await panel.getByRole('button', { name: 'Turn off' }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Turn on the assistant' })).toBeVisible();
  } finally {
    assistant.stop();
    claude.close();
  }
});

test('the assistant explains why it is unavailable and what went wrong', async ({ page }) => {
  const claude = await mockClaude();
  claude.state.signedIn = false;
  const assistant = await startAssistant(claude.url);
  try {
    await createComic(page);
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Assistant' });
    await panel.getByRole('button', { name: 'Turn on the assistant' }).click();
    await panel.getByLabel('Code from the terminal').fill(assistant.code());
    await panel.getByRole('button', { name: 'Connect' }).click();
    await expect(panel).toContainText('Assistant unavailable');
    await expect(panel).toContainText('ant auth login');
    const message = panel.getByLabel('Message to the assistant');
    await message.fill('Hello');
    await expect(panel.getByRole('button', { name: 'Send' })).toBeDisabled();
    await axe(page);

    claude.state.signedIn = true;
    await panel.getByRole('button', { name: 'Check again' }).click();
    await expect(panel).not.toContainText('Assistant unavailable');

    // A request that failed goes back in the box.
    claude.replies.push({ error: { status: 402, type: 'billing_error', message: 'No credit.' } });
    await panel.getByRole('button', { name: 'Send' }).click();
    await expect(panel).toContainText('billing problem');
    await expect(message).toHaveValue('Hello');

    assistant.stop();
    await expect(panel).toContainText('The assistant program stopped.');
  } finally {
    assistant.stop();
    claude.close();
  }
});
