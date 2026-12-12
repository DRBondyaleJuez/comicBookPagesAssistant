/**
 * The app's end of the connection to an AI agent: shows a pairing code, waits
 * for the MCP server on this computer, and runs what the agent asks for
 * through the automation API, marked as the agent's in the history.
 */
import { ApiError, toApiError, type Api, type BatchStep } from '@core/api';
import {
  AGENT_PATH,
  BRIDGE_PORTS,
  MAX_PAIR_ATTEMPTS,
  PROTOCOL_VERSION,
  ServerMessageSchema,
  makeCode,
  normalizeCode,
  pageChanges,
  parseMessage,
  prove,
  randomHex,
  sameProof,
  type AppMessage,
  type ServerMessage,
} from '@core/bridge';
import type { ChangeEvent } from '@core/commands';
import { pageNumber, type PageId } from '@core/model';
import type { ProjectRepository } from '@services/storage';
import { createAppApi, openEditor } from '../api/appApi';
import { tr } from '../i18n';
import { toasts } from '../components';

export type AgentStatus = 'off' | 'waiting' | 'connected';

/** Asks every port again this often while the code is shown. */
const RETRY_MS = 1500;
const RESUME_KEY = 'cbpm.agent.resume';
const FOLLOW_KEY = 'cbpm.agent.follow';

interface Resume {
  port: number;
  key: string;
}

interface Connection {
  port: number;
  socket: WebSocket;
  nonce: string;
  serverNonce: string | null;
}

function readResume(): Resume | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null') as Resume | null;
    return saved && typeof saved.key === 'string' && Number.isInteger(saved.port) ? saved : null;
  } catch {
    return null;
  }
}

const store = (storage: () => Storage, key: string, value: string | null) => {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Storage blocked: the agent has to pair again after a reload.
  }
};

export class AgentLink {
  status = $state<AgentStatus>('off');
  /** The one-time code being shown. */
  code = $state<string | null>(null);
  /** The connected agent's name. */
  client = $state('');
  paused = $state(false);
  /** Open the page the agent is changing. */
  follow = $state(true);
  dialogOpen = $state(false);
  /** The agent's last change, for the dialog. */
  lastChange = $state.raw<{ label: string; pageId: PageId | null; page: number | null } | null>(null);
  /** Changes the agent made since it connected. */
  changes = $state(0);

  private api: Api | null = null;
  // Not shown anywhere, so it needn't be reactive.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  private readonly connections = new Map<number, Connection>();
  private current: Connection | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  /** Calls run one after another, in the order they came. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor() {
    try {
      this.follow = localStorage.getItem(FOLLOW_KEY) !== 'off';
    } catch {
      // Keep the default.
    }
  }

  /** Called once when the app starts; comes back to the agent after a reload. */
  install(repo: ProjectRepository) {
    this.api = createAppApi(repo, 'agent');
    const resume = readResume();
    if (resume) this.connect(resume.port);
  }

  setFollow(on: boolean) {
    this.follow = on;
    store(() => localStorage, FOLLOW_KEY, on ? null : 'off');
  }

  /** Shows a code and waits for an agent. */
  wait() {
    if (this.status !== 'off') return;
    this.newCode();
    this.status = 'waiting';
    this.scan();
  }

  private newCode() {
    this.code = makeCode();
    this.attempts = 0;
  }

  /** Stops waiting, or closes the connection for good. */
  disconnect() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    store(() => sessionStorage, RESUME_KEY, null);
    const open = [...this.connections.values()];
    this.connections.clear();
    this.current = null;
    for (const c of open) {
      if (c.socket.readyState === WebSocket.OPEN) this.send(c, { type: 'bye' });
      c.socket.close();
    }
    this.status = 'off';
    this.code = null;
    this.paused = false;
  }

  private scan() {
    if (this.status !== 'waiting') return;
    for (const port of BRIDGE_PORTS) if (!this.connections.has(port)) this.connect(port);
    this.timer = setTimeout(() => this.scan(), RETRY_MS);
  }

  private connect(port: number) {
    let socket: WebSocket;
    try {
      socket = new WebSocket(`ws://127.0.0.1:${port}${AGENT_PATH}`);
    } catch {
      return;
    }
    const c: Connection = { port, socket, nonce: randomHex(), serverNonce: null };
    this.connections.set(port, c);
    socket.onmessage = (e) => {
      const message = parseMessage(ServerMessageSchema, e.data);
      if (message) void this.receive(c, message);
    };
    socket.onclose = () => this.closed(c);
  }

  private closed(c: Connection) {
    if (this.connections.get(c.port) === c) this.connections.delete(c.port);
    if (c !== this.current) return;
    this.current = null;
    this.status = 'off';
    this.paused = false;
    toasts.show(tr('{0} disconnected', this.client));
  }

  private send(c: Connection, message: AppMessage) {
    if (c.socket.readyState === WebSocket.OPEN) c.socket.send(JSON.stringify(message));
  }

  private async receive(c: Connection, message: ServerMessage) {
    switch (message.type) {
      case 'hello':
        if (message.version !== PROTOCOL_VERSION) {
          c.socket.close();
          toasts.show(
            tr('The agent’s server is a different version. Build it again and restart the agent.'),
            {
              kind: 'warning',
            },
          );
          return;
        }
        c.serverNonce = message.nonce;
        this.send(c, {
          type: 'hello',
          version: PROTOCOL_VERSION,
          nonce: c.nonce,
          resume: this.status === 'off',
        });
        return;
      case 'pair':
        return this.checkPair(c, message);
      case 'welcome':
        if (c === this.current) {
          store(() => sessionStorage, RESUME_KEY, JSON.stringify({ port: c.port, key: message.key }));
        }
        return;
      case 'call':
      case 'batch':
        if (c === this.current) this.run(c, message);
        return;
      case 'bye':
        if (c === this.current) store(() => sessionStorage, RESUME_KEY, null);
        c.socket.close();
        return;
    }
  }

  private async checkPair(c: Connection, message: Extract<ServerMessage, { type: 'pair' }>) {
    const secret = message.resumed ? readResume()?.key : this.code && normalizeCode(this.code);
    const ok =
      !!secret &&
      !!c.serverNonce &&
      !this.current &&
      sameProof(message.proof, await prove(secret, 'server', c.serverNonce, c.nonce));
    // Checking took a moment: the code may have been used or cancelled meanwhile.
    const still = message.resumed ? this.status === 'off' : this.status === 'waiting' && this.code;
    if (!ok || !still || this.current) {
      this.send(c, { type: 'refused' });
      if (!message.resumed && this.status === 'waiting' && ++this.attempts >= MAX_PAIR_ATTEMPTS) {
        this.newCode();
        toasts.show(tr('Too many wrong codes: here is a new one.'), { kind: 'warning' });
      }
      return;
    }
    this.current = c;
    this.client = message.client;
    this.status = 'connected';
    this.code = null;
    this.paused = false;
    this.changes = 0;
    this.lastChange = null;
    if (this.timer) clearTimeout(this.timer);
    this.send(c, { type: 'paired', proof: await prove(secret, 'app', c.serverNonce!, c.nonce) });
    for (const other of [...this.connections.values()]) if (other !== c) other.socket.close();
    if (!message.resumed) {
      this.dialogOpen = false;
      toasts.show(tr('{0} connected', this.client), { kind: 'success' });
    }
  }

  private run(c: Connection, message: Extract<ServerMessage, { type: 'call' | 'batch' }>) {
    this.chain = this.chain.then(async () => {
      try {
        if (c !== this.current) return;
        if (this.paused) {
          throw new ApiError(
            'paused',
            'The person paused agent access',
            'Wait until they resume it; don’t try again by yourself.',
          );
        }
        if (!this.api) throw new ApiError('unavailable', 'The app is still starting');
        const result =
          message.type === 'call'
            ? await this.api.call(message.method, message.input)
            : await this.api.batch(message.steps as BatchStep[], message.label);
        this.send(c, { type: 'result', id: message.id, result });
      } catch (err) {
        this.send(c, { type: 'error', id: message.id, error: toApiError(err).toJSON() });
      }
    });
  }

  /** Shows where the agent worked. The editor calls this for every change to its document. */
  note(event: ChangeEvent) {
    if (event.source !== 'agent') return;
    if (event.origin === 'dispatch') this.changes++;
    const editor = openEditor()?.editor;
    const changes = pageChanges(event.project, event.previous, event.affected.pages);
    // With several pages, stay on the one in view if it changed.
    const shown = changes.find((c) => c.pageId === editor?.currentPageId) ?? changes[0];
    const pageId = shown?.pageId ?? null;
    this.lastChange = { label: event.label, pageId, page: pageId && pageNumber(event.project, pageId) };
    if (!editor || !shown) return;
    const busy = editor.textEdit || editor.crop || editor.imageEdit || editor.view !== 'canvas';
    if (this.follow && !busy && shown.pageId !== editor.currentPageId) editor.openPage(shown.pageId);
    editor.agentFlash = { key: Date.now(), changes };
  }
}

export const agentLink = new AgentLink();
