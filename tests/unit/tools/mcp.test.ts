/** The built MCP server, run as a client runs it. */
import { access, copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import WebSocket from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, normalizeCode, prove, sameProof, type ServerMessage } from '@core/bridge';
import { CbpmDocument } from '../../../tools/shared/cbpmDocument';
import { buildTool } from './build';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let dir: string;
let program: string;
const open: { close(): Promise<void> }[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cbpm-mcp-'));
  program = await buildTool('mcp-server', dir);
}, 60_000);

afterAll(async () => {
  for (const c of open) await c.close();
  await rm(dir, { recursive: true, force: true });
});

async function connect(...args: string[]) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [program, '--port', '0', ...args],
    cwd: dir,
    stderr: 'pipe',
  });
  let log = '';
  transport.stderr?.on('data', (d: Buffer) => (log += d.toString()));
  const client = new Client({ name: 'test-agent', version: '1' });
  await client.connect(transport);
  open.push(client);
  const raw = async (name: string, input: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: input })) as CallToolResult;
  const text = (r: CallToolResult) => (r.content.find((c) => c.type === 'text') as { text: string }).text;
  const call = async <T = Record<string, unknown>>(name: string, input?: Record<string, unknown>) => {
    const result = await raw(name, input);
    if (result.isError) throw new Error(text(result));
    return JSON.parse(text(result)) as T;
  };
  return { client, raw, text, call, port: Number(/port (\d+)/.exec(log)![1]) };
}

describe('file mode', () => {
  it('lists described tools and the resources', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of [
      'list_projects',
      'open_project',
      'get_project_outline',
      'get_page',
      'describe_layout',
      'create_pages',
      'apply_layout_template',
      'split_panel',
      'add_divider',
      'move_node',
      'merge_panels',
      'import_image',
      'set_panel_image',
      'adjust_image',
      'add_text',
      'add_balloon',
      'set_page_notes',
      'group_elements',
      'undo',
      'export',
      'render_page_preview',
    ]) {
      expect(names).toContain(name);
    }
    for (const t of tools) {
      expect(t.description!.length).toBeGreaterThan(20);
      expect(t.inputSchema.type).toBe('object');
      // Tools are called by their own names, not the API's.
      expect(t.description).not.toMatch(/\b(describeLayout|addAsset|listTemplates|getProject)\b/);
    }
    const { resources } = await client.listResources();
    expect(resources).toHaveLength(4);
    for (const { uri } of resources) {
      const { contents } = await client.readResource({ uri });
      expect((contents[0] as { text: string }).text.length).toBeGreaterThan(500);
    }
  });

  it('edits a .cbpm file, keeps a copy and undoes only its own work', async () => {
    const file = join(dir, 'sample.cbpm');
    await copyFile(resolve('tests/fixtures/sample.cbpm'), file);
    const original = await readFile(file);
    await writeFile(join(dir, 'dot.png'), Buffer.from(PNG, 'base64'));
    const { call, raw, text } = await connect('--file', 'sample.cbpm');

    expect(await call('connection_status')).toMatchObject({ mode: 'file', path: file });
    const outline = await call<{ chapters: { id: string }[] }>('get_project_outline');
    const { pages } = await call<{ pages: { pageId: string }[] }>('create_pages', {
      chapterId: outline.chapters[0]!.id,
      count: 1,
    });
    const { pageId } = pages[0]!;
    await call('apply_layout_template', { pageIds: [pageId], template: 'grid-2x2' });
    const { panels } = await call<{ panels: { id: string }[] }>('describe_layout', { pageId });
    expect(panels).toHaveLength(4);
    await call('run_batch', {
      label: 'Letter the page',
      steps: [
        { method: 'import_image', input: { image: 'dot.png' }, as: 'art' },
        { method: 'set_panel_image', input: { panelId: panels[0]!.id, image: '$art.assetId' } },
        { method: 'add_balloon', input: { panelId: panels[1]!.id, text: 'We made it!' } },
      ],
    });
    await call('set_page_notes', { pageId, notes: 'Wrong' });
    expect(await call('undo')).toEqual({ undone: ['Edit page notes'] });

    const { project } = await CbpmDocument.open(file);
    const page = project.pages[pageId as keyof typeof project.pages]!;
    expect(page.layout.panels).toHaveLength(4);
    expect(page.layout.panels.some((p) => p.fill.type === 'image')).toBe(true);
    expect(page.elements).toHaveLength(1);
    expect(page.notes).toBe('');

    // A whole page at once, with art from a file in the same folder.
    const made = await call<{ panels: unknown[] }>('apply_page_spec', {
      pageId,
      spec: {
        rows: [{ panels: [{ image: 'dot.png', description: 'The pier' }, {}] }, { panels: [{}] }],
      },
    });
    expect(made.panels).toHaveLength(3);
    const back = await call<{ spec: { rows: { panels: object[] }[] } }>('get_page_spec', { pageId });
    expect(back.spec.rows.map((r) => r.panels.length)).toEqual([2, 1]);
    expect(back.spec.rows[0]!.panels[0]).toMatchObject({
      description: 'The pier',
      image: expect.stringMatching(/^ast_/) as string,
    });

    const copies = (await readdir(dir)).filter((n) => n.includes('before-agent'));
    expect(copies).toHaveLength(1);
    expect((await readFile(join(dir, copies[0]!))).equals(original)).toBe(true);

    // Errors tell the agent what to do, in the tools' own names.
    const bad = await raw('split_panel', { panelId: 'pnl_none', direction: 'vertical' });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toMatch(/not-found: .*\n.*describe_layout/);
    expect(text(await raw('render_page_preview', { pageId }))).toMatch(/unavailable|not-available|app/i);
  });

  it('does not overwrite changes another program made', async () => {
    const { call, raw, text } = await connect();
    const { path } = await call<{ path: string }>('create_project', { path: 'fresh', name: 'Fresh' });
    await access(path);
    const { chapters } = await call<{ chapters: { pages: { id: string }[] }[] }>('get_project_outline');
    const pageId = chapters[0]!.pages[0]!.id;
    await new Promise((r) => setTimeout(r, 20));
    await (await CbpmDocument.open(path)).save(path);
    const result = await raw('set_page_notes', { pageId, notes: 'Mine' });
    expect(text(result)).toMatch(/^changed-on-disk/);
    // The refused change is not kept in memory either.
    expect(await call('get_page', { pageId })).toMatchObject({ notes: '' });
    expect(text(await raw('create_project', { path, name: 'Again' }))).toMatch(/^exists/);
  });
});

/** The app's side of the protocol, reduced to what the server sees. */
function fakeApp(port: number, secret: string, resume = false) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/agent`, { origin: 'http://localhost:5173' });
  const nonce = 'a1'.repeat(16);
  let serverNonce = '';
  const app = { socket, calls: [] as ServerMessage[], key: '', refused: 0 };
  const ready = new Promise<void>((done) => {
    const send = (m: unknown) => socket.send(JSON.stringify(m));
    socket.on('message', async (data: Buffer) => {
      const m = JSON.parse(data.toString()) as ServerMessage;
      if (m.type === 'hello') {
        serverNonce = m.nonce;
        send({ type: 'hello', version: PROTOCOL_VERSION, nonce, resume });
        setTimeout(done, 50);
      } else if (m.type === 'pair') {
        if (sameProof(m.proof, await prove(secret, 'server', serverNonce, nonce)))
          send({ type: 'paired', proof: await prove(secret, 'app', serverNonce, nonce) });
        else {
          app.refused++;
          send({ type: 'refused' });
        }
      } else if (m.type === 'welcome') app.key = m.key;
      else if (m.type === 'call') {
        app.calls.push(m);
        if (m.method === 'getProject')
          send({ type: 'result', id: m.id, result: { id: 'prj_1', name: 'Live' } });
        else if (m.method === 'renderPagePreview')
          send({
            type: 'result',
            id: m.id,
            result: { dataUrl: `data:image/png;base64,${PNG}`, width: 1, height: 1 },
          });
        else if (m.method === 'exportPages')
          send({
            type: 'result',
            id: m.id,
            result: { files: [{ path: 'ch1/p1.png', bytes: 5, dataUrl: `data:image/png;base64,${PNG}` }] },
          });
        else
          send({
            type: 'error',
            id: m.id,
            error: { code: 'paused', message: 'The person paused agent access' },
          });
      }
    });
  });
  return Object.assign(app, { ready });
}

const refusal = (port: number, origin?: string, path = '/agent') =>
  new Promise<number | undefined>((done) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, origin ? { origin } : {});
    socket.on('unexpected-response', (_req, res) => done(res.statusCode));
    socket.on('open', () => {
      socket.close();
      done(undefined);
    });
    socket.on('error', () => {});
  });

describe('live mode', () => {
  it('refuses websites, programs without an origin and other paths', async () => {
    const { port } = await connect();
    expect(await refusal(port, 'https://evil.example')).toBe(403);
    expect(await refusal(port, 'http://localhost.evil.example')).toBe(403);
    expect(await refusal(port)).toBe(403);
    expect(await refusal(port, 'http://localhost:5173', '/other')).toBe(403);
    expect(await refusal(port, 'http://localhost:5173')).toBeUndefined();
  });

  it('works only with the app that shows the code', async () => {
    const { call, raw, text, port } = await connect();
    expect(text(await raw('connect_app', { code: 'K7QM-3XPD' }))).toMatch(/^no-app/);
    const app = fakeApp(port, normalizeCode('K7QM-3XPD'));
    await app.ready;
    expect(text(await raw('get_project_outline'))).toMatch(/^not-connected/);
    expect(text(await raw('connect_app', { code: 'WRNG-C0DE' }))).toMatch(/^wrong-code/);
    expect(app.refused).toBe(1);
    expect(app.calls).toEqual([]);
    expect(await call('connect_app', { code: 'k7qm 3xpd' })).toMatchObject({
      mode: 'live',
      project: { name: 'Live' },
    });

    // Images on disk are sent along, because the app can't read them.
    await writeFile(join(dir, 'ink.png'), Buffer.from(PNG, 'base64'));
    expect(text(await raw('import_image', { image: 'ink.png' }))).toMatch(/^paused/);
    expect(app.calls.at(-1)).toMatchObject({
      method: 'addAsset',
      input: { image: `data:image/png;base64,${PNG}`, name: 'ink' },
    });
    await raw('undo', { steps: 2 });
    expect(app.calls.at(-1)).toMatchObject({ method: 'undo', input: { steps: 2, onlyMine: true } });
    const preview = await raw('render_page_preview', { pageId: 'pg_1' });
    expect(preview.content[0]).toEqual({ type: 'image', mimeType: 'image/png', data: PNG });

    const { files } = await call<{ files: { path: string }[] }>('export', { folder: 'out', format: 'png' });
    expect((await readFile(files[0]!.path)).toString('base64')).toBe(PNG);
    expect(text(await raw('export', { folder: 'out' }))).toMatch(/^exists/);

    // A reload comes back with the key it was given.
    app.socket.close();
    const again = fakeApp(port, app.key, true);
    await again.ready;
    await expect.poll(() => again.key).not.toBe('');
    expect(await call('connection_status')).toMatchObject({ mode: 'live' });
    again.socket.close();
    await expect.poll(async () => (await call('connection_status')).mode).toBe('none');
  });
});
