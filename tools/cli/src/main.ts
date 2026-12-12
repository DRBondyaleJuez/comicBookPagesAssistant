/** The command line tool: inspects, checks and edits .cbpm files with the same core as the app. */
import { access, readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { ApiError, METHODS, isMethod, type BatchStep } from '@core/api';
import { validateLayout } from '@core/layout';
import { projectWeight } from '@core/metrics';
import {
  PAGE_PRESETS,
  checkIntegrity,
  createProject,
  getPreset,
  liveArea,
  fromMm,
  settingsFromPreset,
  type Project,
} from '@core/model';
import { UsageError, parseArgs, type Args } from '../../shared/args';
import { CbpmDocument, readContents, sha256 } from '../../shared/cbpmDocument';

export interface Io {
  out(text: string): void;
  err(text: string): void;
  /** Everything on standard input. */
  stdin(): Promise<string>;
  cwd: string;
}

const HELP = `Inspects and edits .cbpm comics without opening the app.

  comic info <file>                    Outline, page format and size
  comic validate <file>                Checks the file for damage and broken references
  comic apply <file> <ops.json>        Runs a list of API actions as one change and writes a new file
  comic query <file> <method> [input]  Asks the API something, such as describeLayout '{"pageId":"pg_…"}'
  comic new <file>                     Creates a comic
  comic add-asset <file> <image…>      Adds images to the library
  comic templates [file]               Lists the layout templates
  comic methods [method]               Lists the API methods, or describes one

Options
  -o, --output <file>   Where apply and add-asset write (default: <file>-edited.cbpm)
  --in-place            Change the file itself
  --force               Replace an existing file
  --json                Machine-readable output
  --preset <id>         For new: ${PAGE_PRESETS.map((p) => p.id).join(', ')}
  --chapters <n>        For new (default 1)
  --pages <n>           For new: pages in the whole comic (default 1)
  --name <title>        For new (default: the file's name)

ops.json is a list of { "method", "input", "as"? }. Paths of images are relative to it. "-" reads it
from standard input. See docs/agent for the methods and examples.`;

const bytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const json = (value: unknown) => JSON.stringify(value, null, 2);

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

function need(args: Args, at: number, what: string): string {
  const value = args.rest[at];
  if (!value) throw new UsageError(`Missing ${what}`);
  return value;
}

function count(args: Args, name: string, min: number, max: number): number {
  const raw = args.options[name];
  if (raw === undefined) return 1;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new UsageError(`--${name} must be a whole number from ${min} to ${max}`);
  }
  return n;
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new UsageError(`${what} is not valid JSON: ${(err as Error).message}`);
  }
}

/** Where a changed file goes; never over another file unless told to. */
async function target(args: Args, file: string, cwd: string): Promise<string> {
  if (args.options['in-place']) {
    if (args.options.output) throw new UsageError('Use --output or --in-place, not both');
    return file;
  }
  const given = args.options.output;
  const ext = extname(file);
  const path =
    typeof given === 'string'
      ? resolve(cwd, given)
      : `${file.slice(0, file.length - ext.length)}-edited${ext}`;
  if (!args.options.force && (await exists(path))) {
    throw new UsageError(`${path} already exists; use --force to replace it`);
  }
  return path;
}

type Command = (args: Args, io: Io) => Promise<number | void>;

const info: Command = async (args, io) => {
  const doc = await CbpmDocument.open(resolve(io.cwd, need(args, 0, 'the file')));
  const { project } = doc;
  const outline = await doc.api('api').getProject();
  const weight = projectWeight(project);
  if (args.options.json) {
    const { total, json: data, images, fonts, unusedBytes } = weight;
    io.out(json({ ...outline, weight: { total, document: data, images, fonts, unusedImages: unusedBytes } }));
    return;
  }
  const s = project.settings;
  const size = (mm: number) => Number(fromMm(mm, s.unit, s.dpi).toFixed(3));
  const live = liveArea(s);
  const pages = outline.chapters.reduce((n, c) => n + c.pages.length, 0);
  io.out(
    [
      project.name,
      `${size(s.width)} × ${size(s.height)} ${s.unit}, ${s.dpi} DPI, ${
        s.readingDirection === 'rtl' ? 'right to left' : 'left to right'
      }, live area ${size(live.width)} × ${size(live.height)} ${s.unit}`,
      `${plural(outline.chapters.length, 'chapter')}, ${plural(pages, 'page')}, ${plural(outline.images, 'image')}`,
      `${bytes(weight.total)}: document ${bytes(weight.json)}, images ${bytes(weight.images)}, fonts ${bytes(weight.fonts)}${
        weight.unusedBytes ? ` (${bytes(weight.unusedBytes)} in images no page uses)` : ''
      }`,
      ...outline.chapters.flatMap((c) => [
        '',
        `${c.title || 'Untitled chapter'}  ${c.id}`,
        ...c.pages.map(
          (p) =>
            `  ${String(p.number).padStart(3)}  ${p.id}  ${plural(p.panels, 'panel')}, ${plural(p.balloons, 'balloon')}, ${plural(p.words, 'word')}, ${p.status}${p.title ? `  “${p.title}”` : ''}`,
        ),
      ]),
    ].join('\n'),
  );
};

/** What is wrong in a file that opened. */
function problems(project: Project, files: Map<string, string>, missing: string[]): string[] {
  const names = new Map(Object.values(project.assets).map((a) => [a.hash, `image “${a.name}”`]));
  for (const f of project.fonts) if (f.hash) names.set(f.hash, `font “${f.family}”`);
  const stored = new Set(files.keys());
  return [
    ...checkIntegrity(project).map((i) => `${i.message} (${i.path})`),
    ...Object.values(project.pages).flatMap((page) =>
      validateLayout(page.layout, liveArea(project.settings)).map((i) => `Page ${page.id}: ${i.message}`),
    ),
    ...[...new Set([...missing, ...[...names.keys()].filter((h) => !stored.has(h))])].map(
      (h) => `The ${names.get(h) ?? `file ${h}`} is missing`,
    ),
    ...[...files]
      .filter(([hash, real]) => hash !== real)
      .map(([h]) => `The ${names.get(h) ?? `file ${h}`} is damaged`),
  ];
}

const validate: Command = async (args, io) => {
  const contents = await readContents(resolve(io.cwd, need(args, 0, 'the file')));
  const files = new Map<string, string>();
  for (const [hash, blob] of contents.files) {
    files.set(hash, sha256(new Uint8Array(await blob.arrayBuffer())));
  }
  const found = problems(contents.project, files, contents.missing);
  if (args.options.json) io.out(json({ valid: !found.length, problems: found }));
  else if (found.length)
    io.out([`${plural(found.length, 'problem')}:`, ...found.map((p) => `- ${p}`)].join('\n'));
  else {
    const pages = Object.keys(contents.project.pages).length;
    io.out(`The file is fine: ${plural(pages, 'page')}, ${plural(contents.files.size, 'stored file')}.`);
  }
  return found.length ? 1 : 0;
};

const apply: Command = async (args, io) => {
  const file = resolve(io.cwd, need(args, 0, 'the file'));
  const opsPath = need(args, 1, 'the file with the actions (ops.json), or "-"');
  const text =
    opsPath === '-'
      ? await io.stdin()
      : await readFile(resolve(io.cwd, opsPath), 'utf8').catch(() => {
          throw new UsageError(`${opsPath} cannot be read`);
        });
  const given = parseJson(text, opsPath === '-' ? 'The input' : opsPath);
  const { steps, label } = (Array.isArray(given) ? { steps: given } : given) as {
    steps?: BatchStep[];
    label?: string;
  };
  if (!Array.isArray(steps)) throw new UsageError('The actions must be a list, or { "label", "steps": […] }');
  const output = await target(args, file, io.cwd);
  const doc = await CbpmDocument.open(file);
  const folder = opsPath === '-' ? io.cwd : dirname(resolve(io.cwd, opsPath));
  const results = await doc.api('api', { folder }).batch(steps, label);
  const { bytes: size } = await doc.save(output);
  if (args.options.json) io.out(json({ output, results }));
  else io.out(`Ran ${plural(results.length, 'action')} and wrote ${output} (${bytes(size)})`);
};

const query: Command = async (args, io) => {
  const doc = await CbpmDocument.open(resolve(io.cwd, need(args, 0, 'the file')));
  const method = need(args, 1, 'the method');
  const api = doc.api('api');
  if (isMethod(method) && METHODS[method].kind === 'action') {
    throw new UsageError(`${method} changes the comic; use "apply"`);
  }
  io.out(json(await api.call(method, args.rest[2] ? parseJson(args.rest[2], 'The input') : {})));
};

const create: Command = async (args, io) => {
  const given = need(args, 0, 'the file to create');
  const file = resolve(io.cwd, extname(given) ? given : `${given}.cbpm`);
  if (!args.options.force && (await exists(file))) {
    throw new UsageError(`${file} already exists; use --force to replace it`);
  }
  const presetId = String(args.options.preset ?? 'us-comic');
  const preset = getPreset(presetId);
  if (!preset) {
    throw new UsageError(
      `There is no preset "${presetId}". Choose one of: ${PAGE_PRESETS.map((p) => p.id).join(', ')}`,
    );
  }
  const chapters = count(args, 'chapters', 1, 100);
  const pages = args.options.pages === undefined ? chapters : count(args, 'pages', 0, 2000);
  const name = String(
    args.options.name ??
      file
        .split(/[\\/]/)
        .pop()!
        .replace(/\.[^.]+$/, ''),
  );
  const doc = new CbpmDocument(
    createProject({ name, settings: settingsFromPreset(preset), chapters, pagesPerChapter: 0 }),
  );
  // Pages are shared out evenly, the first chapters taking what is left over.
  const steps: BatchStep[] = doc.project.chapters.flatMap((c, i) => {
    const n = Math.floor(pages / chapters) + (i < pages % chapters ? 1 : 0);
    return n ? [{ method: 'addPages', input: { chapterId: c.id, count: n } }] : [];
  });
  if (steps.length) await doc.api('system').batch(steps);
  await doc.save(file);
  const total = Object.keys(doc.project.pages).length;
  if (args.options.json) io.out(json({ output: file, id: doc.project.id, chapters, pages: total }));
  else io.out(`Created ${file}: ${preset.name}, ${plural(chapters, 'chapter')}, ${plural(total, 'page')}`);
};

const addAsset: Command = async (args, io) => {
  const file = resolve(io.cwd, need(args, 0, 'the file'));
  need(args, 1, 'the image');
  const output = await target(args, file, io.cwd);
  const doc = await CbpmDocument.open(file);
  const images = args.rest.slice(1);
  const added = (await doc.api('api', { folder: io.cwd }).batch(
    images.map((image) => ({ method: 'addAsset', input: { image } })),
    images.length > 1 ? `Import ${images.length} images` : 'Import image',
  )) as { assetId: string; name: string; width: number; height: number }[];
  await doc.save(output);
  if (args.options.json) io.out(json({ output, assets: added }));
  else {
    io.out(
      [...added.map((a) => `${a.assetId}  ${a.name}  ${a.width} × ${a.height} px`), `Wrote ${output}`].join(
        '\n',
      ),
    );
  }
};

const templates: Command = async (args, io) => {
  const doc = args.rest[0]
    ? await CbpmDocument.open(resolve(io.cwd, args.rest[0]))
    : new CbpmDocument(createProject({ name: 'Templates' }));
  const list = await doc.api('api').listTemplates();
  if (args.options.json) io.out(json(list));
  else {
    io.out(
      list
        .map(
          (t) =>
            `${t.id.replace('tpl_builtin-', '').padEnd(22)}${t.name.padEnd(28)}${plural(t.panels, 'panel')}`,
        )
        .join('\n'),
    );
  }
};

const methods: Command = async (args, io) => {
  const help = new CbpmDocument(createProject({ name: 'Help' })).api('api').help(args.rest[0]);
  if (args.options.json || args.rest[0]) io.out(json(help));
  else {
    io.out(
      Object.entries(help as Record<string, string>)
        .map(([name, text]) => `${name.padEnd(20)}${text}`)
        .join('\n'),
    );
  }
};

const render: Command = (_args, io) => {
  io.err(
    'Drawing pages needs a browser, so the command line tool cannot do it.\n' +
      'Open the comic in the app and use Export, or connect an agent through tools/mcp-server:\n' +
      'its live mode offers render_page_preview and export.',
  );
  return Promise.resolve(2);
};

const COMMANDS: Record<string, Command> = {
  info,
  validate,
  apply,
  query,
  new: create,
  'add-asset': addAsset,
  templates,
  methods,
  render,
};

/** Runs one command line and returns the exit code: 0 done, 1 failed, 2 wrong usage. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  try {
    const args = parseArgs(argv, {
      flags: ['json', 'force', 'in-place', 'help'],
      values: ['output', 'preset', 'chapters', 'pages', 'name'],
      short: { o: 'output', h: 'help' },
    });
    const name = args.rest.shift();
    if (!name || name === 'help' || args.options.help) {
      io.out(HELP);
      return name || args.options.help ? 0 : 2;
    }
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    if (!command) throw new UsageError(`Unknown command "${name}"`);
    return (await command(args, io)) ?? 0;
  } catch (err) {
    if (err instanceof UsageError) {
      io.err(`${err.message}\nRun "comic help" for how to use it.`);
      return 2;
    }
    if (err instanceof ApiError) {
      // A method's "call help" hint is worded for the console.
      const hint = err.hint?.replace(/^Call help\("(\w+)"\)/, 'Run "comic methods $1"');
      io.err(`${err.message}${hint ? `\n${hint}` : ''}`);
      return 1;
    }
    io.err(err instanceof Error ? err.message : String(err));
    return 1;
  }
}
