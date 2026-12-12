import Anthropic from '@anthropic-ai/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApi, toApiError, type BatchStep } from '@core/api';
import {
  ASSISTANT_METHODS,
  ASSISTANT_PATH,
  ASSISTANT_VERSION,
  normalizeCode,
  prove,
  randomHex,
  sameProof,
  type AssistantAppMessage,
  type AssistantServerMessage,
} from '@core/bridge';
import { DocumentStore } from '@core/commands';
import { createProject, type PageId } from '@core/model';
import { AssistantServer } from '../../../tools/mcp-server/src/assistant/server';
import { mockClaude, type Reply } from './mockClaude';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((f) => f()));

type Done = Extract<AssistantServerMessage, { type: 'done' }>;

async function setup(replies: Reply[] = []) {
  const claude = await mockClaude(replies);
  const log: string[] = [];
  const server = new AssistantServer({
    ports: [0],
    client: () => new Anthropic({ apiKey: 'test', baseURL: claude.url, maxRetries: 0 }),
    log: (text) => log.push(text),
  });
  const port = (await server.start())!;
  cleanups.push(claude.close, () => server.close());

  const store = new DocumentStore(createProject({ name: 'Harbour', pagesPerChapter: 1 }));
  const pageId = store.project.chapters[0]!.pageIds[0] as PageId;
  const api = createApi({
    source: 'assistant',
    store: () => store,
    renderPage: () =>
      Promise.resolve({ dataUrl: 'data:image/png;base64,AAAA', mime: 'image/png', width: 20, height: 30 }),
  });

  /** An app window that answers calls as the real one does. */
  async function open() {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${ASSISTANT_PATH}`, {
      origin: 'http://localhost:5173',
    });
    cleanups.push(() => socket.terminate());
    const got: AssistantServerMessage[] = [];
    const waiting: (() => void)[] = [];
    const calls: string[] = [];
    const send = (m: AssistantAppMessage) => socket.send(JSON.stringify(m));
    socket.on('message', (data: Buffer) => {
      const m = JSON.parse(data.toString()) as AssistantServerMessage;
      got.push(m);
      waiting.splice(0).forEach((f) => f());
      if (m.type !== 'call' && m.type !== 'batch') return;
      calls.push(m.type === 'call' ? m.method : 'batch');
      (m.type === 'call' ? api.call(m.method, m.input) : api.batch(m.steps as BatchStep[], m.label)).then(
        (result) => send({ type: 'result', id: m.id, result }),
        (err: unknown) => send({ type: 'error', id: m.id, error: toApiError(err).toJSON() }),
      );
    });
    const next = async <T extends AssistantServerMessage['type']>(...types: T[]) => {
      for (;;) {
        const i = got.findIndex((m) => (types as string[]).includes(m.type));
        if (i >= 0) return got.splice(i, 1)[0] as Extract<AssistantServerMessage, { type: T }>;
        await new Promise<void>((f) => waiting.push(f));
      }
    };
    const hello = await next('hello');
    const nonce = randomHex();
    send({ type: 'hello', version: ASSISTANT_VERSION, nonce });
    const pair = async (secret: string, resumed = false) => {
      send({ type: 'pair', proof: await prove(secret, 'assistant-app', hello.nonce, nonce), resumed });
      return next('paired', 'refused');
    };
    const ask = async (text: string): Promise<Done & { answer: string }> => {
      send({ type: 'ask', text, state: { page: 1 } });
      const done = await next('done');
      const answer = got.flatMap((m) => (m.type === 'text' && m.kind === 'answer' ? [m.text] : [])).join('');
      for (let i = got.length - 1; i >= 0; i--) if (got[i]!.type === 'text') got.splice(i, 1);
      return { ...done, answer };
    };
    return { hello, nonce, send, next, pair, ask, calls, got };
  }
  const connect = async () => {
    const app = await open();
    expect((await app.pair(normalizeCode(server.code))).type).toBe('paired');
    await app.next('status');
    return app;
  };
  return { claude, server, log, store, pageId, open, connect };
}

describe('pairing', () => {
  it('takes the code once, proves itself back and resumes with the key', async () => {
    const { server, open } = await setup();
    const app = await open();
    const code = normalizeCode(server.code);
    expect((await app.pair('WRONG')).type).toBe('refused');
    const paired = await app.pair(code);
    if (paired.type !== 'paired') throw new Error('refused');
    const proof = await prove(code, 'assistant-server', app.hello.nonce, app.nonce);
    expect(sameProof(paired.proof, proof)).toBe(true);
    expect(await app.next('status')).toMatchObject({ available: true, model: 'claude-opus-5-5' });

    const second = await open();
    expect((await second.pair(code)).type).toBe('refused');
    expect((await second.pair(paired.key, true)).type).toBe('paired');
    const third = await open();
    expect((await third.pair(paired.key, true)).type).toBe('refused');
  });

  it('answers nobody before pairing and changes the code after wrong ones', async () => {
    const { server, claude, open, log } = await setup();
    const app = await open();
    app.send({ type: 'ask', text: 'Hi', state: null });
    const code = server.code;
    for (let i = 0; i < 5; i++) await app.pair('WRONG');
    expect(server.code).not.toBe(code);
    expect(log.at(-1)).toContain(server.code);
    expect(claude.requests).toHaveLength(0);
  });

  it('says when nobody is signed in and looks again', async () => {
    const { claude, connect } = await setup();
    const app = await connect();
    claude.state.signedIn = false;
    app.send({ type: 'check' });
    expect(await app.next('status')).toMatchObject({ available: false, reason: 'credentials' });
    expect(await app.ask('Hi')).toMatchObject({ end: 'credentials', dropped: true });
    claude.state.signedIn = true;
    app.send({ type: 'check' });
    expect(await app.next('status')).toMatchObject({ available: true });
  });
});

describe('conversation', () => {
  it('runs tools in the app and goes on with their results', async () => {
    const { claude, store, pageId, connect } = await setup([]);
    claude.replies.push(
      {
        blocks: [
          { note: 'Laying out the page.' },
          {
            tool: 'apply_page_spec',
            input: {
              pageId,
              spec: { rows: [{ panels: [{}] }, { panels: [{ balloons: [{ text: 'Hi' }] }, {}] }] },
            },
          },
          { tool: 'split_panel', input: { panelId: 'pnl_none', direction: 'vertical' } },
        ],
      },
      { blocks: [{ tool: 'render_page_preview', input: { pageId } }] },
      { blocks: [{ text: 'Three panels, done.' }] },
      { blocks: [{ text: 'Sure.' }] },
    );
    const app = await connect();
    const done = await app.ask('Three panels please');
    expect(done).toMatchObject({ end: 'end', dropped: false, answer: 'Three panels, done.' });
    expect(app.calls).toEqual(['applyPageSpec', 'splitPanel', 'renderPagePreview']);
    expect(store.project.pages[pageId]!.layout.panels).toHaveLength(3);
    expect(store.history.entries.map((e) => e.source)).toEqual(['assistant']);

    const [first, second, third] = claude.requests;
    expect(first).toMatchObject({
      model: 'claude-opus-5-5',
      thinking: { type: 'adaptive', display: 'updates' },
      fallbacks: 'default',
    });
    // The API is not asked to keep the conversation.
    expect(claude.requests.every((r) => !('thread' in r))).toBe(true);
    expect(first!.messages[0]!.content.map((b) => b.text)).toEqual([
      '<app_state>\n{"page":1}\n</app_state>',
      'Three panels please',
    ]);
    // Fields with a default are not required of the model.
    const split = first!.tools.find((t) => t.name === 'split_panel')!;
    expect(split.input_schema.required).toEqual(['panelId']);
    expect(first!.tools.every((t) => t.eager_input_streaming)).toBe(true);

    const results = second!.messages[2]!.content;
    expect(results).toHaveLength(2);
    expect(results[1]).toMatchObject({ type: 'tool_result', is_error: true });
    expect(JSON.stringify(results[1])).toMatch(/not-found.*describe_layout/);
    const image = JSON.stringify(third!.messages[4]!.content);
    expect(image).toContain('"data":"AAAA"');

    // Everything before stays the same, so that thinking stays valid and is read from the cache.
    await app.ask('Thanks');
    const last = claude.requests[3]!;
    expect(last.messages.slice(0, 5)).toEqual(third!.messages);
    expect(last.messages).toHaveLength(7);
    expect([last.system, last.tools]).toEqual([first!.system, first!.tools]);
  });

  it('offers only tools that stay inside the comic', async () => {
    const { claude, connect } = await setup([]);
    claude.replies.push(
      { blocks: [{ tool: 'run_batch', input: { steps: [{ method: 'run_command', input: {} }] } }] },
      { blocks: [{ text: 'No.' }] },
    );
    const app = await connect();
    await app.ask('Run it');
    const names = claude.requests[0]!.tools.map((t) => t.name);
    expect(names).toHaveLength(ASSISTANT_METHODS.length + 1);
    for (const name of ['export', 'open_project', 'list_projects', 'import_image', 'run_command', 'redo']) {
      expect(names).not.toContain(name);
    }
    expect(app.calls).toEqual([]);
    expect(JSON.stringify(claude.requests[1]?.messages)).toContain('can’t be part of a batch');
  });

  it('stops, and can go on afterwards', async () => {
    const { claude, connect } = await setup([]);
    claude.replies.push({ blocks: [{ text: 'Well ' }], wait: true }, { blocks: [{ text: 'Hello.' }] });
    const app = await connect();
    const turn = app.ask('Tell me a lot');
    await app.next('break');
    app.send({ type: 'stop' });
    expect(await turn).toMatchObject({ end: 'stopped', dropped: true });
    expect(await app.ask('Hi')).toMatchObject({ end: 'end', answer: 'Hello.' });
    expect(claude.requests[1]!.messages).toHaveLength(1);
  });

  it('never runs a tool whose input was cut off or refused', async () => {
    const { claude, pageId, connect } = await setup([]);
    const tool = { tool: 'remove_pages', input: {} };
    claude.replies.push(
      { blocks: [{ tool: 'delete_pages', input: { pageIds: [pageId] } }], stop: 'max_tokens' },
      { blocks: [{ text: 'I ' }, { ...tool, tool: 'delete_pages' }], stop: 'refusal' },
      { blocks: [{ text: 'Fine.' }] },
    );
    const app = await connect();
    expect(await app.ask('One')).toMatchObject({ end: 'length', dropped: true });
    expect(await app.ask('Two')).toMatchObject({ end: 'refusal', detail: 'Not this.', dropped: true });
    expect(app.calls).toEqual([]);
    await app.ask('Three');
    expect(claude.requests[2]!.messages).toHaveLength(1);
  });

  it('asks again when the connection breaks, without running tools twice', async () => {
    const { claude, pageId, store, connect } = await setup([]);
    claude.replies.push(
      { blocks: [{ tool: 'set_page_notes', input: { pageId, notes: 'Dusk' } }] },
      { blocks: [{ text: 'Hal' }], hangUp: true },
      { blocks: [{ text: 'Done.' }] },
    );
    const app = await connect();
    expect(await app.ask('Note it')).toMatchObject({ end: 'end', dropped: false });
    expect(app.calls).toEqual(['setPageNotes']);
    expect(store.history.entries).toHaveLength(1);
    expect(claude.requests[2]!.messages).toEqual(claude.requests[1]!.messages);
  });

  it.each([
    [402, 'billing_error', 'billing'],
    [429, 'rate_limit_error', 'rate-limit'],
    [529, 'overloaded_error', 'overloaded'],
    [400, 'invalid_request_error', 'error'],
  ])('explains a %i', async (status, type, end) => {
    const { connect } = await setup([{ error: { status, type, message: 'Because.' } }]);
    const app = await connect();
    const done = await app.ask('Hi');
    expect(done).toMatchObject({ end, dropped: true });
    expect(done.detail).toContain('Because.');
  });

  it('forgets the conversation on request', async () => {
    const { claude, connect } = await setup();
    const app = await connect();
    await app.ask('One');
    app.send({ type: 'reset' });
    await app.ask('Two');
    expect(claude.requests[1]!.messages).toHaveLength(1);
  });
});
