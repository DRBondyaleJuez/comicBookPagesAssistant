/** A real MCP server paired with the app, driven by an MCP client. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { buildTool } from '../unit/tools/build';
import { settle, type Win } from './canvas-helpers';
import { createComic, expect, test } from './fixtures';

let dir: string;
let program: string;

test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cbpm-live-'));
  program = await buildTool('mcp-server', dir);
});
test.afterAll(() => rm(dir, { recursive: true, force: true }));

async function startAgent() {
  const client = new Client({ name: 'test', title: 'Test Agent', version: '1' });
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [program], cwd: dir, stderr: 'ignore' }),
  );
  const raw = async (name: string, input: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: input })) as CallToolResult;
  const text = (r: CallToolResult) => (r.content.find((c) => c.type === 'text') as { text: string }).text;
  const call = async <T = Record<string, unknown>>(name: string, input?: Record<string, unknown>) => {
    const result = await raw(name, input);
    if (result.isError) throw new Error(text(result));
    return JSON.parse(text(result)) as T;
  };
  return { client, raw, text, call };
}

const currentPage = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).cbpmEditor.currentPageId as string);

test('an agent pairs with a code, works live and can be paused', async ({ page }) => {
  const agent = await startAgent();
  try {
    await createComic(page);
    await page.getByRole('button', { name: 'Connect AI agent' }).click();
    const dialog = page.getByRole('dialog', { name: 'Connect AI agent' });
    const code = await dialog.getByLabel('Pairing code').innerText();
    expect((await new AxeBuilder({ page }).include('dialog[open]').analyze()).violations).toEqual([]);

    await expect
      .poll(async () => (await agent.call<{ appsWaiting: number }>('connection_status')).appsWaiting)
      .toBeGreaterThan(0);
    expect(agent.text(await agent.raw('connect_app', { code: 'AAAA-AAAA' }))).toMatch(/^wrong-code/);
    expect(await agent.call('connect_app', { code })).toMatchObject({
      mode: 'live',
      project: { name: 'Test comic' },
    });
    await expect(dialog).toBeHidden();
    const chip = page.getByTestId('agent-chip');
    await expect(chip).toContainText('Agent connected');

    // It changes another page: the app follows it there and outlines the change.
    const first = await currentPage(page);
    const { pages } = await agent.call<{ pages: { pageId: string }[] }>('create_pages', {
      template: 'grid-2x2',
    });
    const { pageId } = pages[0]!;
    expect(pageId).not.toBe(first);
    await expect.poll(() => currentPage(page)).toBe(pageId);
    const highlight = page.getByTestId('agent-highlight');
    await expect(highlight.locator('polygon')).toHaveCount(4);
    const { panels } = await agent.call<{ panels: { id: string }[] }>('describe_layout', { pageId });
    await agent.call('add_balloon', { panelId: panels[0]!.id, text: 'Hello from the agent' });
    await expect(highlight.locator('rect')).toHaveCount(1);
    await expect(highlight).toBeHidden({ timeout: 6000 });

    // An image from disk, and a picture of the result.
    await writeFile(join(dir, 'art.png'), await page.screenshot());
    await agent.call('set_panel_image', { panelId: panels[1]!.id, image: 'art.png' });
    const preview = await agent.raw('render_page_preview', { pageId });
    expect(preview.content[0]).toMatchObject({ type: 'image' });
    const { files } = await agent.call<{ files: { path: string }[] }>('export', {
      folder: 'pages',
      pageIds: [pageId],
    });
    expect((await readFile(files[0]!.path)).subarray(1, 4).toString()).toBe('PNG');

    // The history says who did it, and a version from before was kept.
    await settle(page);
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(page.getByText('Before agent changes')).toHaveCount(1);

    await chip.getByRole('button', { name: 'Pause agent' }).click();
    await expect(chip).toContainText('Agent paused');
    expect(agent.text(await agent.raw('create_pages'))).toMatch(/^paused/);
    await chip.getByRole('button', { name: 'Resume agent' }).click();

    // The person's own step is out of the agent's reach.
    await page.evaluate(() => {
      const { cbpmStore, cbpmEditor } = window as unknown as Win;
      cbpmStore.dispatch({
        type: 'page.setNotes',
        payload: { pageId: cbpmEditor.currentPageId, notes: 'Mine' },
      });
    });
    expect(await agent.call('undo', { steps: 3 })).toMatchObject({ undone: [] });

    // A reload comes back by itself.
    await page.reload();
    await expect(chip).toContainText('Agent connected');
    expect(await agent.call('connection_status')).toMatchObject({
      mode: 'live',
      project: { name: 'Test comic' },
    });

    await chip.getByRole('button', { name: 'Agent connected' }).click();
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await expect(chip).toBeHidden();
    await expect.poll(async () => (await agent.call('connection_status')).mode).toBe('none');
    // Disconnecting is final: a reload doesn't bring it back.
    await page.reload();
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    await expect(chip).toBeHidden();
  } finally {
    await agent.client.close();
  }
});
