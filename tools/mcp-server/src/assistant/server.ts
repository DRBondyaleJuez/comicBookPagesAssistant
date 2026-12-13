/**
 * The assistant's end of the connection: pairs with the app by a code shown in
 * the terminal, then answers its messages. The app never sees credentials and
 * runs every tool call itself.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { WebSocket } from 'ws';
import { ApiError } from '@core/api';
import {
  ASSISTANT_PATH,
  ASSISTANT_VERSION,
  AssistantAppMessageSchema,
  MAX_PAIR_ATTEMPTS,
  makeCode,
  normalizeCode,
  parseMessage,
  prove,
  randomHex,
  sameProof,
  type AssistantAppMessage,
  type AssistantServerMessage,
} from '@core/bridge';
import { LocalSocket, type SocketOptions } from '../socket';
import { Conversation, MODEL, availability } from './conversation';
import type { AppCalls } from './tools';

/** Drawing a page of heavy art takes a while; more than this means the app hangs. */
const CALL_TIMEOUT_MS = 2 * 60_000;

interface Waiting {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

/** One app window and its chat. */
class Chat implements AppCalls {
  readonly nonce = randomHex();
  appNonce: string | null = null;
  key: string | null = null;
  private readonly calls = new Map<number, Waiting>();
  private nextId = 1;
  private turn: AbortController | null = null;
  private conversation: Conversation;

  constructor(
    private readonly socket: WebSocket,
    private readonly client: () => Anthropic,
  ) {
    this.conversation = new Conversation(client, this);
  }

  send(message: AssistantServerMessage) {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private request(message: (id: number) => AssistantServerMessage): Promise<unknown> {
    if (!this.turn || this.turn.signal.aborted)
      return Promise.reject(new ApiError('stopped', 'The person stopped you'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.calls.delete(id);
        reject(new ApiError('timeout', 'The app did not answer'));
      }, CALL_TIMEOUT_MS);
      this.calls.set(id, { resolve, reject, timer });
      this.send(message(id));
    });
  }

  call(method: string, input: unknown) {
    return this.request((id) => ({ type: 'call', id, method, input }));
  }

  batch(steps: { method: string; input?: unknown; as?: string }[], label?: string) {
    return this.request((id) => ({ type: 'batch', id, steps, ...(label ? { label } : {}) }));
  }

  answer(message: Extract<AssistantAppMessage, { type: 'result' | 'error' }>) {
    const call = this.calls.get(message.id);
    if (!call) return;
    this.calls.delete(message.id);
    clearTimeout(call.timer);
    if (message.type === 'result') call.resolve(message.result);
    else call.reject(new ApiError(message.error.code, message.error.message, message.error.hint));
  }

  async ask(text: string, state: unknown) {
    if (this.turn) return;
    const turn = new AbortController();
    this.turn = turn;
    const { conversation } = this;
    const result = await conversation.ask(text, state, turn.signal, {
      text: (kind, part) => this.turn === turn && this.send({ type: 'text', kind, text: part }),
      gap: () => this.turn === turn && this.send({ type: 'break' }),
    });
    // After a reset nobody is waiting for this answer.
    if (this.turn !== turn) return;
    this.turn = null;
    this.send({ type: 'done', ...result });
  }

  stop() {
    this.turn?.abort();
    for (const call of this.calls.values()) {
      clearTimeout(call.timer);
      call.reject(new ApiError('stopped', 'The person stopped you'));
    }
    this.calls.clear();
  }

  reset() {
    this.stop();
    this.turn = null;
    this.conversation = new Conversation(this.client, this);
  }
}

export interface AssistantOptions extends SocketOptions {
  /** Makes a client; it finds the credentials of this computer by itself. */
  client: () => Anthropic;
  /** Tells the person in the terminal. */
  log: (text: string) => void;
}

export class AssistantServer {
  private readonly sockets: LocalSocket;
  private anthropic: Anthropic | null = null;
  /** Keys of paired windows, to come back with after a reload. */
  private readonly keys = new Set<string>();
  private attempts = 0;
  code = makeCode();

  constructor(private readonly options: AssistantOptions) {
    this.sockets = new LocalSocket(ASSISTANT_PATH, (ws) => this.accept(ws), options);
  }

  get port(): number | null {
    return this.sockets.port;
  }

  start(): Promise<number | null> {
    return this.sockets.start();
  }

  /** Looks for credentials again each time, since the person may have signed in meanwhile. */
  async status(): Promise<Extract<AssistantServerMessage, { type: 'status' }>> {
    try {
      this.anthropic = this.options.client();
    } catch (err) {
      return {
        type: 'status',
        available: false,
        model: MODEL,
        reason: 'credentials',
        detail: (err as Error).message,
      };
    }
    return { type: 'status', model: MODEL, ...(await availability(this.anthropic)) };
  }

  private client(): Anthropic {
    return (this.anthropic ??= this.options.client());
  }

  private newCode(why: string) {
    this.code = makeCode();
    this.attempts = 0;
    this.options.log(`${why} ${this.code}`);
  }

  private accept(socket: WebSocket) {
    const chat = new Chat(socket, () => this.client());
    socket.on('close', () => chat.stop());
    socket.on('message', (data, binary) => {
      const message = binary
        ? null
        : parseMessage(AssistantAppMessageSchema, (data as Buffer).toString('utf8'));
      if (!message) socket.close(1003, 'Not a message');
      else void this.receive(chat, socket, message);
    });
    chat.send({ type: 'hello', version: ASSISTANT_VERSION, nonce: chat.nonce });
  }

  private async receive(chat: Chat, socket: WebSocket, message: AssistantAppMessage) {
    if (message.type === 'hello') {
      if (message.version === ASSISTANT_VERSION) chat.appNonce = message.nonce;
      else socket.close(1002, 'Different version');
      return;
    }
    if (message.type === 'bye') {
      if (chat.key) this.keys.delete(chat.key);
      socket.close();
      return;
    }
    if (message.type === 'pair') return this.pair(chat, message);
    // Everything else spends credit or touches a chat: only for a paired window.
    if (!chat.key) return;
    switch (message.type) {
      case 'check':
        return chat.send(await this.status());
      case 'ask':
        return chat.ask(message.text, message.state);
      case 'stop':
        return chat.stop();
      case 'reset':
        return chat.reset();
      default:
        chat.answer(message);
    }
  }

  private async pair(chat: Chat, { proof, resumed }: Extract<AssistantAppMessage, { type: 'pair' }>) {
    if (!chat.appNonce || chat.key) return;
    const { nonce, appNonce } = chat;
    const proves = async (secret: string) =>
      sameProof(proof, await prove(secret, 'assistant-app', nonce, appNonce));

    let secret: string | null = null;
    if (resumed) {
      for (const key of this.keys) if (await proves(key)) secret = key;
    } else if (await proves(normalizeCode(this.code))) secret = normalizeCode(this.code);

    // Checking took a moment: the code may have been used meanwhile.
    if (!secret || (resumed ? !this.keys.delete(secret) : secret !== normalizeCode(this.code))) {
      chat.send({ type: 'refused' });
      if (!resumed && ++this.attempts >= MAX_PAIR_ATTEMPTS) this.newCode('Too many wrong codes. New code:');
      return;
    }
    chat.key = randomHex(32);
    this.keys.add(chat.key);
    if (!resumed) this.newCode('The app is connected. To connect another window, use the code');
    chat.send({
      type: 'paired',
      proof: await prove(secret, 'assistant-server', nonce, appNonce),
      key: chat.key,
    });
    chat.send(await this.status());
  }

  close() {
    this.sockets.close();
  }
}
