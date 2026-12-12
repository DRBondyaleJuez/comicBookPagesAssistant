/** The server's end of the live connection: a WebSocket on this computer only, with one paired app. */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { ApiError, type ApiErrorInfo } from '@core/api';
import {
  AGENT_PATH,
  AppMessageSchema,
  BRIDGE_PORTS,
  PROTOCOL_VERSION,
  normalizeCode,
  parseMessage,
  prove,
  randomHex,
  sameProof,
  type AppMessage,
  type ServerMessage,
} from '@core/bridge';

/** Exports of long comics take a while. */
const CALL_TIMEOUT_MS = 10 * 60_000;
const PAIR_TIMEOUT_MS = 5000;
const PING_MS = 20_000;
/** Images and exports travel as data URLs. */
const MAX_MESSAGE_BYTES = 512 * 1024 * 1024;

interface Waiting {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

/** One app connection, before or after pairing. */
class AppConnection {
  readonly nonce = randomHex();
  appNonce: string | null = null;
  alive = true;
  /** Resolved with the app's answer to a pairing attempt. */
  answer: ((message: AppMessage | null) => void) | null = null;

  constructor(readonly socket: WebSocket) {}

  send(message: ServerMessage) {
    this.socket.send(JSON.stringify(message));
  }
}

export interface BridgeOptions {
  /** Ports to try, in order. */
  ports?: readonly number[];
  /** Where the app may be served from besides this computer, such as https://comics.example.com. */
  origins?: readonly string[];
  onChange?: () => void;
}

/** Only pages served from this computer (or an allowed site) may connect: any website can try. */
export function originAllowed(origin: string | undefined, allowed: readonly string[] = []): boolean {
  if (!origin) return false;
  if (allowed.includes(origin)) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    return /^https?:$/.test(protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  } catch {
    return false;
  }
}

export class Bridge {
  port: number | null = null;
  private http: Server | null = null;
  private sockets: WebSocketServer | null = null;
  private readonly waiting = new Set<AppConnection>();
  private app: AppConnection | null = null;
  /** What a paired app comes back with after a reload. */
  private key: string | null = null;
  private readonly calls = new Map<number, Waiting>();
  private nextId = 1;
  private heartbeat: NodeJS.Timeout | null = null;
  /** The agent's name, told to the app. */
  client = 'AI agent';

  constructor(private readonly options: BridgeOptions = {}) {}

  get connected(): boolean {
    return this.app !== null;
  }

  /** Apps showing a code. */
  get waitingApps(): number {
    return [...this.waiting].filter((c) => c.appNonce).length;
  }

  /** Listens on the first free port. Returns null when all are taken. */
  async start(): Promise<number | null> {
    for (const port of this.options.ports ?? BRIDGE_PORTS) {
      const server = createServer((_req, res) => {
        res
          .writeHead(426, { 'content-type': 'text/plain' })
          .end('This is the Comic Panel Manager agent bridge.');
      });
      const listening = await new Promise<boolean>((resolve) => {
        server.once('error', () => resolve(false));
        server.listen(port, '127.0.0.1', () => resolve(true));
      });
      if (!listening) continue;
      const address = server.address();
      this.port = typeof address === 'object' && address ? address.port : port;
      this.http = server;
      this.listen(server);
      return this.port;
    }
    return null;
  }

  private listen(server: Server) {
    const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
    this.sockets = sockets;
    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      // The Host check stops a website that points its own name at this computer.
      const host = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '');
      if (!host || req.url !== AGENT_PATH || !originAllowed(req.headers.origin, this.options.origins)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      sockets.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
    });
    this.heartbeat = setInterval(() => this.ping(), PING_MS);
    this.heartbeat.unref();
  }

  private ping() {
    for (const c of [...this.waiting, ...(this.app ? [this.app] : [])]) {
      if (!c.alive) c.socket.terminate();
      c.alive = false;
      c.socket.ping();
    }
  }

  private accept(socket: WebSocket) {
    const c = new AppConnection(socket);
    this.waiting.add(c);
    socket.on('pong', () => (c.alive = true));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => this.drop(c));
    socket.on('message', (data, binary) => {
      const message = binary ? null : parseMessage(AppMessageSchema, (data as Buffer).toString('utf8'));
      if (!message) socket.close(1003, 'Not a message');
      else this.receive(c, message);
    });
    c.send({ type: 'hello', version: PROTOCOL_VERSION, nonce: c.nonce });
  }

  private receive(c: AppConnection, message: AppMessage) {
    switch (message.type) {
      case 'hello':
        if (message.version !== PROTOCOL_VERSION) {
          c.socket.close(1002, 'Different version');
          return;
        }
        c.appNonce = message.nonce;
        if (message.resume && this.key) void this.attempt(c, this.key, true);
        this.options.onChange?.();
        return;
      case 'paired':
      case 'refused':
        c.answer?.(message);
        return;
      case 'bye':
        if (c === this.app) this.key = null;
        c.socket.close();
        return;
      case 'result':
      case 'error': {
        // Only the paired app is asked anything.
        const call = c === this.app ? this.calls.get(message.id) : undefined;
        if (!call) return;
        this.calls.delete(message.id);
        clearTimeout(call.timer);
        if (message.type === 'result') call.resolve(message.result);
        else call.reject(fromInfo(message.error));
      }
    }
  }

  private drop(c: AppConnection) {
    this.waiting.delete(c);
    c.answer?.(null);
    if (c === this.app) {
      this.app = null;
      for (const call of this.calls.values()) {
        clearTimeout(call.timer);
        call.reject(
          new ApiError('disconnected', 'The app closed the connection before answering', RECONNECT),
        );
      }
      this.calls.clear();
    }
    this.options.onChange?.();
  }

  /** Proves the secret to one app and checks its proof in return. */
  private async attempt(c: AppConnection, secret: string, resumed: boolean): Promise<boolean> {
    if (!c.appNonce || c.answer) return false;
    const proof = await prove(secret, 'server', c.nonce, c.appNonce);
    const answer = await new Promise<AppMessage | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), PAIR_TIMEOUT_MS);
      c.answer = (m) => {
        clearTimeout(timer);
        resolve(m);
      };
      c.send({ type: 'pair', proof, client: this.client, resumed });
    });
    c.answer = null;
    if (answer?.type !== 'paired') return false;
    if (!sameProof(answer.proof, await prove(secret, 'app', c.nonce, c.appNonce))) {
      c.socket.close(1008, 'Wrong proof');
      return false;
    }
    if (c.socket.readyState !== c.socket.OPEN) return false;
    const old = this.app;
    this.waiting.delete(c);
    this.app = c;
    if (old && old !== c) {
      old.send({ type: 'bye' });
      old.socket.close();
    }
    this.key = randomHex(32);
    c.send({ type: 'welcome', key: this.key });
    this.options.onChange?.();
    return true;
  }

  /** Pairs with the app showing this code. */
  async pair(code: string): Promise<void> {
    if (this.port === null) {
      throw new ApiError(
        'no-port',
        `Ports ${BRIDGE_PORTS[0]}–${BRIDGE_PORTS.at(-1)} are all in use`,
        'Close other agent sessions that use this server and start it again.',
      );
    }
    const ready = [...this.waiting].filter((c) => c.appNonce);
    if (!ready.length) {
      throw new ApiError(
        'no-app',
        'No app is waiting to connect',
        'Ask the person to open the app and press “Connect AI agent”, then use the code it shows.',
      );
    }
    for (const c of ready) if (await this.attempt(c, normalizeCode(code), false)) return;
    throw new ApiError(
      'wrong-code',
      'That is not the code the app is showing',
      'Ask the person to read it again. After a few wrong tries the app makes a new one.',
    );
  }

  private request(message: (id: number) => ServerMessage): Promise<unknown> {
    const { app } = this;
    if (!app) return Promise.reject(new ApiError('not-connected', 'The app is not connected', RECONNECT));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.calls.delete(id);
        reject(
          new ApiError('timeout', 'The app did not answer', 'Look at the app; it may be asking something.'),
        );
      }, CALL_TIMEOUT_MS);
      this.calls.set(id, { resolve, reject, timer });
      app.send(message(id));
    });
  }

  call(method: string, input: unknown): Promise<unknown> {
    return this.request((id) => ({ type: 'call', id, method, input }));
  }

  batch(steps: readonly unknown[], label?: string): Promise<unknown> {
    return this.request((id) => ({ type: 'batch', id, steps: [...steps], ...(label ? { label } : {}) }));
  }

  close() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const c of [...this.waiting, ...(this.app ? [this.app] : [])]) {
      if (c === this.app) c.send({ type: 'bye' });
      c.socket.close();
    }
    this.sockets?.close();
    this.http?.close();
  }
}

const RECONNECT =
  'Ask the person to press “Connect AI agent” in the app and tell you the code, then call connect_app with it.';

const fromInfo = ({ code, message, hint }: ApiErrorInfo) => new ApiError(code, message, hint);
