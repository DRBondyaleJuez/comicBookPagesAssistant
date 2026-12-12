/** The MCP server: tools and resources over whichever comic is open, in the app or in a file. */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js';
import {
  ApiError,
  apiDocs,
  documentSchema,
  imageSlots,
  toApiError,
  type BatchStep,
  type ExportedFile,
  type RenderedPage,
} from '@core/api';
import { builtinTemplates } from '@core/layout';
import guide from '../../../docs/agent/README.md';
import { imageDataUrl } from '../../shared/images';
import type { Bridge } from './bridge';
import { FileComic } from './files';
import {
  METHOD_TOOLS,
  SERVER_TOOLS,
  forTools,
  imagePaths,
  methodOf,
  toolList,
  type MethodTool,
  type ServerTool,
} from './tools';

const INSTRUCTIONS = `Comic Panel Manager: plan, lay out and letter comic pages.

Two ways to work:
- Live: the person has the app open. Ask them to press "Connect AI agent" and tell you the code, then call connect_app. They see every change, can undo it, and can pause you.
- File: call open_project with the path of a .cbpm file. There is no preview or export in this mode.

Start with get_project_outline, then describe_layout for the page you work on. Lengths are millimetres from the page's top-left corner. Panels come from dividing the page: split, move dividers or merge; never place them. To plan or rebuild a whole page use apply_page_spec; to correct one use the single tools, with run_batch for several changes at once. In live mode, look at your work with render_page_preview after changing a page. Read the resource comic://guide for the concepts and recipes.`;

const RESOURCES = [
  { uri: 'comic://guide', name: 'Agent guide', mimeType: 'text/markdown', read: () => forTools(guide) },
  {
    uri: 'comic://reference',
    name: 'Method reference',
    mimeType: 'text/markdown',
    read: () => forTools(apiDocs()['REFERENCE.md']!),
  },
  {
    uri: 'comic://schema/document',
    name: 'Document JSON Schema',
    mimeType: 'application/schema+json',
    read: () => JSON.stringify(documentSchema()),
  },
  {
    uri: 'comic://templates',
    name: 'Layout template catalog',
    mimeType: 'application/json',
    read: () =>
      JSON.stringify(
        builtinTemplates().map((t) => ({
          id: t.id,
          name: t.name,
          category: t.category,
          panels: t.layout.panels.length,
        })),
      ),
  },
];

const textResult = (value: unknown): CallToolResult => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }],
});

/** Turns "data:image/png;base64,…" into its parts. */
function splitDataUrl(url: string): { mimeType: string; data: string } {
  const comma = url.indexOf(',');
  return { mimeType: url.slice(5, comma).replace(/;.*$/, ''), data: url.slice(comma + 1) };
}

export class ComicServer {
  readonly server: Server;
  private file: FileComic | null = null;

  constructor(
    private readonly bridge: Bridge,
    version: string,
    private readonly cwd: string = process.cwd(),
  ) {
    this.server = new Server(
      { name: 'comic-panels', title: 'Comic Book Panel Manager', version },
      { capabilities: { tools: {}, resources: {} }, instructions: INSTRUCTIONS },
    );
    const { server } = this;
    const tools = toolList();
    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: tools as never }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      try {
        return await this.callTool(params.name, params.arguments ?? {});
      } catch (err) {
        const { code, message, hint } = toApiError(err);
        // Hints about help() are for the console; here the schema says it all.
        const advice = hint && !hint.startsWith('Call help(') ? `\n${forTools(hint)}` : '';
        return {
          isError: true,
          content: [{ type: 'text', text: `${code}: ${forTools(message)}${advice}` }],
        };
      }
    });
    server.setRequestHandler(ListResourcesRequestSchema, () => ({
      resources: RESOURCES.map(({ uri, name, mimeType }) => ({ uri, name, mimeType })),
    }));
    server.setRequestHandler(ReadResourceRequestSchema, ({ params }) => {
      const found = RESOURCES.find((r) => r.uri === params.uri);
      if (!found) throw new Error(`There is no resource ${params.uri}`);
      return { contents: [{ uri: found.uri, mimeType: found.mimeType, text: found.read() }] };
    });
    server.oninitialized = () => {
      const client = server.getClientVersion();
      if (client) bridge.client = client.title ?? client.name;
    };
  }

  async openFile(path: string): Promise<void> {
    this.file = await FileComic.open(resolve(this.cwd, path));
  }

  private path(given: unknown): string {
    return isAbsolute(String(given)) ? String(given) : resolve(this.cwd, String(given));
  }

  /** Calls the API on the open file, or else on the connected app. */
  private async call(method: string, input: Record<string, unknown>): Promise<unknown> {
    if (this.file) return this.file.call(method, input);
    return this.bridge.call(method, await this.withImages(method, input));
  }

  /** The app can't read files, so images named by path or address are sent along. */
  private async withImages(method: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const out = structuredClone(input);
    for (const { holder, key, source } of imageSlots(imagePaths(method), out)) {
      if (/^(ast_|data:|\$)/.test(source)) continue;
      try {
        const { dataUrl, name } = await imageDataUrl(source, this.cwd);
        holder[key] = dataUrl;
        if (method === 'addAsset') out.name ??= name;
      } catch (err) {
        throw new ApiError('bad-image', `The image could not be read: ${(err as Error).message}`);
      }
    }
    return out;
  }

  private async callTool(name: string, input: Record<string, unknown>): Promise<CallToolResult> {
    if (Object.hasOwn(SERVER_TOOLS, name)) return this.serverTool(name as ServerTool, input);
    if (!Object.hasOwn(METHOD_TOOLS, name))
      throw new ApiError('unknown-tool', `There is no tool called ${name}`);
    const method = METHOD_TOOLS[name as MethodTool];
    if (method === 'undo') return textResult(await this.call(method, { ...input, onlyMine: true }));
    const result = await this.call(method, input);
    if (method !== 'renderPagePreview') return textResult(result);
    const { dataUrl, width, height } = result as RenderedPage;
    return {
      content: [
        { type: 'image', ...splitDataUrl(dataUrl) },
        { type: 'text', text: `${width} × ${height} px` },
      ],
    };
  }

  private async serverTool(name: ServerTool, input: Record<string, unknown>): Promise<CallToolResult> {
    switch (name) {
      case 'connect_app':
        await this.bridge.pair(String(input.code ?? ''));
        // The app takes over from a file.
        this.file = null;
        return textResult(await this.status());
      case 'connection_status':
        return textResult(await this.status());
      case 'open_project': {
        if (input.path) {
          await this.openFile(this.path(input.path));
          return textResult(await this.call('getProject', {}));
        }
        if (!input.projectId) throw new ApiError('invalid-input', 'Give a path or a projectId');
        if (!this.bridge.connected) this.file = null;
        const outline = await this.bridge.call('openProject', { projectId: input.projectId });
        this.file = null;
        return textResult(outline);
      }
      case 'create_project': {
        const { path, ...options } = input;
        if (!path) return textResult(await this.bridge.call('createProject', options));
        const full = this.path(path);
        this.file = await FileComic.create(/\.cbpm$/i.test(full) ? full : `${full}.cbpm`, options);
        return textResult({ path: this.file.path, ...((await this.call('getProject', {})) as object) });
      }
      case 'run_batch': {
        const steps = (Array.isArray(input.steps) ? input.steps : []).map((s) => {
          const step = s as BatchStep;
          return { ...step, method: methodOf(String(step?.method)) };
        });
        const label = typeof input.label === 'string' ? input.label : undefined;
        if (this.file) return textResult(await this.file.batch(steps, label));
        const ready = await Promise.all(
          steps.map(async (s) => ({
            ...s,
            input: await this.withImages(s.method, (s.input ?? {}) as Record<string, unknown>),
          })),
        );
        return textResult(await this.bridge.batch(ready, label));
      }
      case 'export':
        return textResult(await this.export(input));
    }
  }

  private async export(input: Record<string, unknown>) {
    const folder = this.path(input.folder);
    const { pageIds, chapterIds, settings, format, overwrite } = input;
    const { files } = (await this.call('exportPages', {
      ...(pageIds ? { pageIds } : {}),
      ...(chapterIds ? { chapterIds } : {}),
      settings: { ...(settings as object | undefined), format: format ?? 'png' },
      destination: 'data',
    })) as { files: ExportedFile[] };
    const targets = files.map((f) => ({ ...f, full: join(folder, f.path) }));
    for (const t of targets) {
      const inside = relative(folder, t.full);
      if (inside.startsWith('..') || isAbsolute(inside))
        throw new ApiError('bad-path', `${t.path} leaves the folder`);
      if (!overwrite && (await stat(t.full).catch(() => null))) {
        throw new ApiError('exists', `${t.full} already exists`, 'Choose another folder, or set overwrite.');
      }
    }
    for (const t of targets) {
      await mkdir(dirname(t.full), { recursive: true });
      await writeFile(t.full, Buffer.from(splitDataUrl(t.dataUrl ?? '').data, 'base64'));
    }
    return { files: targets.map((t) => ({ path: t.full, bytes: t.bytes })) };
  }

  private async status() {
    if (this.file) {
      const { name } = (await this.call('getProject', {})) as { name: string };
      return { mode: 'file', path: this.file.path, project: name };
    }
    if (this.bridge.connected) {
      const project = await this.bridge.call('getProject', {}).then(
        (p) => ({ id: (p as { id: string }).id, name: (p as { name: string }).name }),
        (err: unknown) => {
          if (toApiError(err).code === 'no-project') return null;
          throw err;
        },
      );
      return {
        mode: 'live',
        project,
        ...(project ? {} : { next: 'No comic is open in the app: use list_projects and open_project.' }),
      };
    }
    return {
      mode: 'none',
      appsWaiting: this.bridge.waitingApps,
      next: 'Ask the person to press “Connect AI agent” in the app and tell you the code, then call connect_app. Or open a .cbpm file with open_project.',
    };
  }
}
