/** A stand-in for the Claude API on this computer: streams scripted answers and keeps the requests. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Block =
  | { text: string }
  | { note: string }
  | { tool: string; input: unknown }
  /** Tool input cut off in the middle. */
  | { tool: string; json: string };

export interface Reply {
  blocks?: Block[];
  stop?: 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal';
  /** Answer with an HTTP error instead. */
  error?: { status: number; type: string; message: string };
  /** Break the connection after the blocks. */
  hangUp?: boolean;
  /** Keep the answer open after the blocks, until the client gives up. */
  wait?: boolean;
}

export interface ClaudeRequest {
  model: string;
  system: string;
  thinking: unknown;
  fallbacks: unknown;
  tools: { name: string; input_schema: Record<string, unknown>; eager_input_streaming?: boolean }[];
  messages: { role: string; content: { type: string; [key: string]: unknown }[] }[];
}

export async function mockClaude(replies: Reply[] = []) {
  const requests: ClaudeRequest[] = [];
  const state = { signedIn: true };
  const server = createServer((req, res) => {
    const fail = (status: number, type: string, message: string) =>
      res
        .writeHead(status, { 'content-type': 'application/json', 'x-should-retry': 'false' })
        .end(JSON.stringify({ type: 'error', error: { type, message } }));
    if (!state.signedIn) return void fail(401, 'authentication_error', 'invalid x-api-key');
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return void res.end(JSON.stringify({ type: 'model', id: req.url!.split('/').pop() }));
    }
    let body = '';
    req.on('data', (part) => (body += part));
    req.on('end', () => {
      const request = JSON.parse(body) as ClaudeRequest;
      requests.push(request);
      const reply = replies.shift() ?? { blocks: [{ text: 'OK' }] };
      if (reply.error) return fail(reply.error.status, reply.error.type, reply.error.message);
      const blocks = reply.blocks ?? [];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type: string, data: object) =>
        res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      const usage = { input_tokens: 10, output_tokens: 5 };
      send('message_start', {
        message: {
          id: `msg_${requests.length}`,
          type: 'message',
          role: 'assistant',
          model: request.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage,
        },
      });
      blocks.forEach((b, index) => {
        const [block, deltas] =
          'text' in b
            ? [
                { type: 'text', text: '' },
                b.text.split(/(?<= )/).map((text) => ({ type: 'text_delta', text })),
              ]
            : 'note' in b
              ? [
                  { type: 'thinking', thinking: '', signature: '' },
                  [
                    { type: 'thinking_delta', thinking: b.note },
                    { type: 'signature_delta', signature: 'sig' },
                  ],
                ]
              : [
                  { type: 'tool_use', id: `toolu_${requests.length}_${index}`, name: b.tool, input: {} },
                  [
                    {
                      type: 'input_json_delta',
                      partial_json: 'json' in b ? b.json : JSON.stringify(b.input),
                    },
                  ],
                ];
        send('content_block_start', { index, content_block: block });
        for (const delta of deltas as object[]) send('content_block_delta', { index, delta });
        send('content_block_stop', { index });
      });
      if (reply.wait) return;
      if (reply.hangUp) return void setTimeout(() => res.destroy(), 50);
      const stop = reply.stop ?? (blocks.some((b) => 'tool' in b) ? 'tool_use' : 'end_turn');
      send('message_delta', {
        delta: {
          stop_reason: stop,
          stop_sequence: null,
          ...(stop === 'refusal'
            ? { stop_details: { type: 'refusal', category: null, explanation: 'Not this.' } }
            : {}),
        },
        usage,
      });
      send('message_stop', {});
      res.end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** The answers still to come, in order. */
    replies,
    requests,
    state,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
