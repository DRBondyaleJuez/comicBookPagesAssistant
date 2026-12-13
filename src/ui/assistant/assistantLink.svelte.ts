/**
 * The app's end of the assistant: connects to the assistant server on this
 * computer with the code from its terminal, keeps the chat, and runs what the
 * assistant asks for through the automation API. Off until the person turns
 * it on, because messages and pages then go to the Claude API.
 */
import { ApiError, METHODS, toApiError, type Api, type BatchStep } from '@core/api';
import {
  ASSISTANT_PATH,
  ASSISTANT_VERSION,
  AssistantServerMessageSchema,
  BRIDGE_PORTS,
  assistantState,
  isAssistantMethod,
  normalizeCode,
  pageChanges,
  parseMessage,
  prove,
  randomHex,
  sameProof,
  type AssistantAppMessage,
  type AssistantServerMessage,
  type PageChange,
  type TurnEnd,
  type UnavailableReason,
} from '@core/bridge';
import { restoreVersion, type ChangeEvent } from '@core/commands';
import { pageNumber, type PageId, type Project } from '@core/model';
import type { ProjectRepository } from '@services/storage';
import { showChanges } from '../agent/showChanges';
import { createAppApi, openEditor, type OpenEditor } from '../api/appApi';
import { tr } from '../i18n';
import { describeActivity, describeChange } from './describe';

/** off: not turned on · closed: no server · connecting · open: paired. */
export type AssistantStatus = 'off' | 'closed' | 'connecting' | 'open';
/** Why the last attempt to connect failed. */
export type ConnectProblem = 'not-running' | 'wrong-code' | 'version' | 'lost';

export type ChatItem = { id: number } & (
  | { kind: 'person' | 'answer' | 'note'; text: string }
  | { kind: 'change'; text: string; page: number | null; changes: PageChange[] }
  | { kind: 'end'; end: Exclude<TurnEnd, 'end'>; detail?: string }
  | { kind: 'undone' }
);
type NewItem = ChatItem extends infer T ? (T extends unknown ? Omit<T, 'id'> : never) : never;

interface Connection {
  port: number;
  socket: WebSocket;
  nonce: string;
  secret: string;
  resumed: boolean;
  serverNonce: string | null;
}

const ON_KEY = 'cbpm.assistant.on';
const RESUME_KEY = 'cbpm.assistant.resume';
/** A server on this computer answers at once. */
const CONNECT_MS = 2500;
/** The longest side, in px, of a page drawn for the assistant: enough to judge it, cheap to look at. */
const PREVIEW_PX = 1500;

function readResume(): { port: number; key: string } | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null') as {
      port: number;
      key: string;
    } | null;
    return saved && typeof saved.key === 'string' && Number.isInteger(saved.port) ? saved : null;
  } catch {
    return null;
  }
}

const save = (storage: () => Storage, key: string, value: string | null) => {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Storage blocked: it has to be turned on and connected again after a reload.
  }
};

export class AssistantLink {
  /** The panel beside the page. */
  panelOpen = $state(false);
  status = $state<AssistantStatus>('off');
  problem = $state<ConnectProblem | null>(null);
  /** Whether Claude can be used with the sign-in of this computer; null while asking. */
  available = $state<boolean | null>(null);
  reason = $state<UnavailableReason>('other');
  detail = $state('');
  items = $state<ChatItem[]>([]);
  /** What the person is writing; a request that failed comes back here. */
  draft = $state('');
  busy = $state(false);
  activity = $state('');
  /** Assistant changes that "Undo all" takes back. */
  changes = $state(0);
  /** The person changed the comic since the assistant's first change. */
  mixed = $state(false);

  private api: Api | null = null;
  private connections: Connection[] = [];
  private current: Connection | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private nextId = 1;
  /** The next text starts a new paragraph. */
  private gap = true;
  /** The comic before the assistant's first change. */
  private base: Project | null = null;
  /** The editor the current request is about. */
  private asked: OpenEditor | null = null;
  /** The page it was last seen working on; the view follows until the person goes elsewhere. */
  private following: PageId | null = null;
  private captured: ChangeEvent[] = [];
  private tellUndone = false;
  private chain: Promise<unknown> = Promise.resolve();

  /** Called once when the app starts; comes back after a reload. */
  install(repo: ProjectRepository) {
    this.api = createAppApi(repo, 'assistant');
    try {
      if (localStorage.getItem(ON_KEY) !== 'on') return;
    } catch {
      return;
    }
    this.status = 'closed';
    const resume = readResume();
    if (resume) this.open([resume.port], resume.key, true);
  }

  turnOn() {
    save(() => localStorage, ON_KEY, 'on');
    if (this.status === 'off') this.status = 'closed';
  }

  turnOff() {
    save(() => localStorage, ON_KEY, null);
    save(() => sessionStorage, RESUME_KEY, null);
    this.drop(true);
    this.status = 'off';
    this.problem = null;
    this.items = [];
  }

  /** Connects with the code the terminal shows. */
  connect(code: string) {
    const secret = normalizeCode(code);
    if (!secret || this.status !== 'closed') return;
    this.open(BRIDGE_PORTS, secret, false);
  }

  private open(ports: readonly number[], secret: string, resumed: boolean) {
    this.status = 'connecting';
    this.problem = null;
    for (const port of ports) {
      let socket: WebSocket;
      try {
        socket = new WebSocket(`ws://127.0.0.1:${port}${ASSISTANT_PATH}`);
      } catch {
        continue;
      }
      const c: Connection = { port, socket, nonce: randomHex(), secret, resumed, serverNonce: null };
      this.connections.push(c);
      socket.onmessage = (e) => {
        const message = parseMessage(AssistantServerMessageSchema, e.data);
        if (message) void this.receive(c, message);
      };
      socket.onclose = () => this.closed(c);
    }
    this.timer = setTimeout(() => this.failed(), CONNECT_MS);
  }

  /** No server took the code (or the key of an earlier session). */
  private failed() {
    if (this.status !== 'connecting') return;
    const resumed = this.connections.some((c) => c.resumed);
    const problem = this.problem;
    this.drop(false);
    if (resumed) save(() => sessionStorage, RESUME_KEY, null);
    this.status = 'closed';
    // After a reload there is nothing the person did wrong.
    this.problem = resumed ? null : (problem ?? 'not-running');
  }

  /** Closes every connection; `bye` also makes the server forget this window. */
  private drop(bye: boolean) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const open = this.connections;
    this.connections = [];
    if (bye && this.current) this.send({ type: 'bye' });
    this.current = null;
    this.available = null;
    this.busy = false;
    for (const c of open) c.socket.close();
  }

  private closed(c: Connection) {
    if (!this.connections.includes(c)) return;
    this.connections = this.connections.filter((o) => o !== c);
    if (c === this.current) {
      this.drop(false);
      save(() => sessionStorage, RESUME_KEY, null);
      this.status = 'closed';
      this.problem = 'lost';
    } else if (this.status === 'connecting' && !this.connections.length) this.failed();
  }

  private send(message: AssistantAppMessage, c = this.current) {
    if (c?.socket.readyState === WebSocket.OPEN) c.socket.send(JSON.stringify(message));
  }

  private async receive(c: Connection, message: AssistantServerMessage) {
    switch (message.type) {
      case 'hello':
        if (c.serverNonce) return;
        if (message.version !== ASSISTANT_VERSION) {
          this.problem = 'version';
          c.socket.close();
          return;
        }
        c.serverNonce = message.nonce;
        this.send({ type: 'hello', version: ASSISTANT_VERSION, nonce: c.nonce }, c);
        this.send(
          {
            type: 'pair',
            proof: await prove(c.secret, 'assistant-app', message.nonce, c.nonce),
            resumed: c.resumed,
          },
          c,
        );
        return;
      case 'refused':
        this.problem = 'wrong-code';
        c.socket.close();
        return;
      case 'paired': {
        const right =
          !!c.serverNonce &&
          sameProof(message.proof, await prove(c.secret, 'assistant-server', c.serverNonce, c.nonce));
        if (!right || this.current || this.status !== 'connecting') return c.socket.close();
        if (this.timer) clearTimeout(this.timer);
        this.current = c;
        this.status = 'open';
        this.problem = null;
        // The server starts a new conversation with each connection.
        this.items = [];
        for (const other of [...this.connections]) if (other !== c) other.socket.close();
        save(() => sessionStorage, RESUME_KEY, JSON.stringify({ port: c.port, key: message.key }));
        return;
      }
    }
    if (c !== this.current) {
      // Comes right after "paired", whose proof may still be being checked.
      if (message.type === 'status') this.setAvailable(message);
      return;
    }
    switch (message.type) {
      case 'status':
        return this.setAvailable(message);
      case 'break':
        this.gap = true;
        return;
      case 'text':
        return this.write(message.kind, message.text);
      case 'call':
      case 'batch':
        return this.run(c, message);
      case 'done':
        return this.done(message);
    }
  }

  private setAvailable(status: Extract<AssistantServerMessage, { type: 'status' }>) {
    this.available = status.available;
    this.reason = status.reason ?? 'other';
    this.detail = status.detail ?? '';
  }

  /** Asks the server to look for a sign-in again. */
  check() {
    this.available = null;
    this.send({ type: 'check' });
  }

  private add(item: NewItem) {
    this.items.push({ id: this.nextId++, ...item } as ChatItem);
    this.gap = true;
  }

  private write(kind: 'answer' | 'note', text: string) {
    if (!this.busy) return;
    const last = this.items.at(-1);
    if (!this.gap && last?.kind === kind) last.text += text;
    else if (text.trim()) this.add({ kind, text: text.trimStart() });
    else return;
    this.gap = false;
    this.activity = '';
  }

  ask() {
    const text = this.draft.trim();
    const open = openEditor();
    if (!text || !open || !this.available || this.busy) return;
    const { store, editor } = open;
    this.asked = open;
    this.following = editor.currentPageId;
    const state = {
      ...assistantState(store.project, {
        pageId: editor.currentPageId,
        panelIds: [...editor.selectedPanelIds],
        dividerIds: [...editor.selectedEdgeIds],
        elementIds: [...editor.selectedElementIds],
      }),
      ...(this.tellUndone ? { note: 'The person undid all the changes you had made.' } : {}),
    };
    this.tellUndone = false;
    this.draft = '';
    this.busy = true;
    this.activity = '';
    this.add({ kind: 'person', text });
    this.send({ type: 'ask', text, state });
  }

  stop() {
    this.send({ type: 'stop' });
  }

  private done({ end, detail, dropped }: Extract<AssistantServerMessage, { type: 'done' }>) {
    this.busy = false;
    this.asked = null;
    if (dropped && !this.draft) {
      // The assistant won't remember it: give it back to send again or change.
      const request = this.items.findLast((i) => i.kind === 'person');
      if (request?.kind === 'person') {
        this.draft = request.text;
        if (this.items.at(-1) === request) this.items.pop();
      }
    }
    if (end !== 'end') this.add({ kind: 'end', end, ...(detail ? { detail } : {}) });
  }

  /** Starts over. Its changes stay in the comic and can still be undone together. */
  newChat() {
    this.busy = false;
    this.asked = null;
    this.items = [];
    this.gap = true;
    this.send({ type: 'reset' });
  }

  private run(c: Connection, message: Extract<AssistantServerMessage, { type: 'call' | 'batch' }>) {
    // One after another, in the order they came.
    this.chain = this.chain.then(async () => {
      try {
        const result = await this.perform(message);
        this.send({ type: 'result', id: message.id, result }, c);
      } catch (err) {
        this.send({ type: 'error', id: message.id, error: toApiError(err).toJSON() }, c);
      }
    });
  }

  private async perform(message: Extract<AssistantServerMessage, { type: 'call' | 'batch' }>) {
    const open = this.asked;
    if (!this.busy || !open || !this.api) throw new ApiError('stopped', 'The person stopped you');
    if (openEditor()?.store !== open.store)
      throw new ApiError('closed', 'The person closed the comic you were working on');
    const steps = message.type === 'batch' ? message.steps : [message];
    const refused = steps.find((s) => !isAssistantMethod(s.method));
    if (refused) throw new ApiError('not-allowed', `${refused.method} is not for the assistant`);

    this.activity = describeActivity(steps[0]?.method ?? '');
    this.captured = [];
    try {
      return message.type === 'batch'
        ? await this.api.batch(message.steps as BatchStep[], message.label)
        : await this.api.call(message.method, this.adapt(message.method, message.input, open));
    } finally {
      this.activity = '';
      const events = this.captured;
      this.captured = [];
      if (events.length) this.record(open, message, events);
    }
  }

  /** Keeps page pictures at a size that is quick to send and cheap to look at. */
  private adapt(method: string, input: unknown, { store }: OpenEditor): unknown {
    if (method !== 'renderPagePreview') return input;
    const { width, height } = store.project.settings;
    const most = Math.floor(PREVIEW_PX / (Math.max(width, height) / 25.4));
    const { dpi } = METHODS.renderPagePreview.input.parse(input);
    return { ...(input as object), dpi: Math.max(36, Math.min(dpi, most)) };
  }

  /** Adds the line for a change to the chat and shows it on the page. */
  private record(
    { editor }: OpenEditor,
    message: Extract<AssistantServerMessage, { type: 'call' | 'batch' }>,
    events: ChangeEvent[],
  ) {
    const before = events[0]!.previous;
    const after = events.at(-1)!.project;
    const touched = events.flatMap((e) => e.affected.pages).filter((id, i, all) => all.indexOf(id) === i);
    const changes = pageChanges(after, before, touched);
    const shown = changes.find((c) => c.pageId === editor.currentPageId) ?? changes[0];
    const text =
      message.type === 'batch'
        ? message.label || tr('Made {0} changes', message.steps.length)
        : describeChange(
            message.method as Parameters<typeof describeChange>[0],
            message.method === 'undo' ? { steps: events.length } : message.input,
            before,
            after,
          );
    this.add({ kind: 'change', text, page: shown ? pageNumber(after, shown.pageId) : null, changes });
    if (!shown) return;
    showChanges(editor, changes, shown.pageId, editor.currentPageId === this.following);
    if (editor.currentPageId === shown.pageId) this.following = shown.pageId;
  }

  /** Goes to what a line in the chat is about. False when that is no longer there. */
  show(changes: PageChange[]): boolean {
    const open = openEditor();
    const there = changes.filter((c) => open?.store.project.pages[c.pageId]);
    if (!open || !there.length) return false;
    const { editor } = open;
    const target = there.find((c) => c.pageId === editor.currentPageId) ?? there[0]!;
    editor.view = 'canvas';
    if (target.pageId !== editor.currentPageId) editor.openPage(target.pageId);
    editor.agentFlash = { key: Date.now(), changes: there };
    return true;
  }

  /** The editor calls this for every change to its document. */
  note(event: ChangeEvent) {
    if (event.origin === 'replace') return this.forgetChanges();
    if (event.source !== 'assistant') {
      if (this.base) this.mixed = true;
      return;
    }
    if (this.asked) this.captured.push(event);
    if (event.origin === 'undo') this.changes = Math.max(0, this.changes - 1);
    else {
      this.base ??= event.previous;
      this.changes++;
    }
    if (this.changes === 0) this.forgetChanges();
  }

  private forgetChanges() {
    this.base = null;
    this.changes = 0;
    this.mixed = false;
  }

  /** Puts the comic back as it was before the assistant's first change, as one step that can be undone. */
  undoAll() {
    const open = openEditor();
    if (!open || !this.base || this.busy) return;
    const { base } = this;
    this.forgetChanges();
    open.store.run(restoreVersion, { project: base, name: tr('Before the assistant') });
    this.tellUndone = true;
    if (this.items.length) this.add({ kind: 'undone' });
  }

  /** The chat is about one comic: it ends when the editor closes. */
  leave() {
    if (this.items.length || this.busy) this.newChat();
    this.forgetChanges();
    this.tellUndone = false;
    this.draft = '';
  }
}

export const assistantLink = new AssistantLink();
