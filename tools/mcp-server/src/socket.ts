/** A WebSocket server that only pages served from this computer (or an allowed site) can reach. */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { BRIDGE_PORTS } from '@core/bridge';

const PING_MS = 20_000;
/** Images and exports travel as data URLs. */
const MAX_MESSAGE_BYTES = 512 * 1024 * 1024;

export interface SocketOptions {
  /** Ports to try, in order. */
  ports?: readonly number[];
  /** Where the app may be served from besides this computer, such as https://comics.example.com. */
  origins?: readonly string[];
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

export class LocalSocket {
  port: number | null = null;
  private http: Server | null = null;
  private sockets: WebSocketServer | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private readonly quiet = new WeakSet<WebSocket>();

  constructor(
    private readonly path: string,
    private readonly accept: (socket: WebSocket) => void,
    private readonly options: SocketOptions = {},
  ) {}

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
      if (!host || req.url !== this.path || !originAllowed(req.headers.origin, this.options.origins)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      sockets.handleUpgrade(req, socket, head, (ws) => {
        ws.on('pong', () => this.quiet.delete(ws));
        ws.on('error', () => ws.terminate());
        this.accept(ws);
      });
    });
    this.heartbeat = setInterval(() => this.ping(), PING_MS);
    this.heartbeat.unref();
  }

  /** Drops connections that did not answer the last ping. */
  private ping() {
    for (const ws of this.sockets?.clients ?? []) {
      if (this.quiet.has(ws)) ws.terminate();
      this.quiet.add(ws);
      ws.ping();
    }
  }

  close() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.sockets?.close();
    this.http?.close();
  }
}
