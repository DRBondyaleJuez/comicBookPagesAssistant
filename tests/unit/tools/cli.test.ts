import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, orderedPageIds } from '@core/model';
import { main } from '../../../tools/cli/src/main';
import { readContents } from '../../../tools/shared/cbpmDocument';
import { buildTool } from './build';

const SAMPLE = resolve('tests/fixtures/sample.cbpm');
const ART = resolve('public/icons/icon-192.png');

describe('command line tool', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'cbpm-cli-'));
    await copyFile(SAMPLE, join(dir, 'sample.cbpm'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  async function run(argv: string[], stdin = '') {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(argv, {
      out: (t) => out.push(t),
      err: (t) => err.push(t),
      stdin: () => Promise.resolve(stdin),
      cwd: dir,
    });
    return { code, out: out.join('\n'), err: err.join('\n') };
  }
  const json = async (...argv: string[]) => JSON.parse((await run([...argv, '--json'])).out) as never;
  /** Rewrites parts of the sample file's archive. */
  async function tamper(change: (zip: JSZip) => unknown) {
    const path = join(dir, 'sample.cbpm');
    const zip = await JSZip.loadAsync(await readFile(path));
    await change(zip);
    await writeFile(path, await zip.generateAsync({ type: 'nodebuffer' }));
  }

  it('shows the outline and the weight', async () => {
    const { code, out } = await run(['info', 'sample.cbpm']);
    expect(code).toBe(0);
    expect(out).toContain('Sample file');
    expect(out).toContain('2 chapters, 5 pages, 1 image');
    expect(out).toContain('1  pg_');
    expect(await json('info', 'sample.cbpm')).toMatchObject({
      name: 'Sample file',
      weight: { images: 2417 },
      chapters: [{ pages: [{ panels: 4, balloons: 2 }, {}, {}] }, {}],
    });
  });

  it('validates good and broken files', async () => {
    expect(await run(['validate', 'sample.cbpm'])).toMatchObject({
      code: 0,
      out: expect.stringMatching(/fine: 5 pages/),
    });
    await tamper(async (zip) => {
      const project = JSON.parse(await zip.file('project.json')!.async('string')) as {
        chapters: { pageIds: string[] }[];
      };
      project.chapters[1]!.pageIds.push(project.chapters[0]!.pageIds[0]!);
      zip.file('project.json', JSON.stringify(project));
      zip.file(zip.file(/^assets\//)[0]!.name, 'different bytes');
    });
    const { code, out } = await run(['validate', 'sample.cbpm']);
    expect(code).toBe(1);
    expect(out).toContain('2 problems');
    expect(out).toMatch(/image “icon-192” is damaged/);
    await tamper((zip) => zip.remove(zip.file(/^assets\//)[0]!.name));
    expect((await run(['validate', 'sample.cbpm'])).out).toContain('is missing');
    await writeFile(join(dir, 'junk.cbpm'), 'not a zip');
    expect(await run(['validate', 'junk.cbpm'])).toMatchObject({ code: 1, err: 'This is not a .cbpm file.' });
  });

  it('applies actions as one change, with images next to the list', async () => {
    await copyFile(ART, join(dir, 'art.png'));
    const steps = [
      { method: 'addPages', input: { template: 'grid-2x2' }, as: 'p' },
      { method: 'setPanelImage', input: { panelId: '$p.pages.0.panelIds.0', image: 'art.png' } },
      { method: 'addBalloon', input: { panelId: '$p.pages.0.panelIds.1', text: 'From the terminal' } },
    ];
    await writeFile(join(dir, 'ops.json'), JSON.stringify(steps));
    expect(await run(['apply', 'sample.cbpm', 'ops.json'])).toMatchObject({ code: 0 });
    const { project, files } = await readContents(join(dir, 'sample-edited.cbpm'));
    const page = project.pages[orderedPageIds(project).at(-1)!]!;
    expect(page.elements).toMatchObject([{ type: 'balloon', text: 'From the terminal' }]);
    // The same picture was already in the file.
    expect(files.size).toBe(1);
    expect(Object.keys((await readContents(join(dir, 'sample.cbpm'))).project.pages)).toHaveLength(5);

    expect(await run(['apply', 'sample.cbpm', 'ops.json'])).toMatchObject({
      code: 2,
      err: expect.stringMatching(/--force/),
    });
    expect((await run(['apply', 'sample.cbpm', 'ops.json', '-o', 'other.cbpm'])).code).toBe(0);
  });

  it('writes nothing when an action fails', async () => {
    const ops = JSON.stringify({
      label: 'Try',
      steps: [{ method: 'addPages' }, { method: 'splitPanel', input: { panelId: 'pnl_nothere0000' } }],
    });
    const r = await run(['apply', 'sample.cbpm', '-'], ops);
    expect(r.code).toBe(1);
    expect(r.err).toContain('Step 2 (splitPanel): Panel pnl_nothere0000 does not exist');
    expect(await readdir(dir)).toEqual(['sample.cbpm']);
    expect(await run(['apply', 'sample.cbpm', '-'], '{ nope')).toMatchObject({
      code: 2,
      err: expect.stringMatching(/not valid JSON/),
    });
  });

  it('creates a comic, adds images and answers queries', async () => {
    expect(await run(['new', 'fresh', '--preset', 'a4', '--chapters', '3', '--pages', '22'])).toMatchObject({
      code: 0,
    });
    const info = (await json('info', 'fresh.cbpm')) as {
      pageSize: { width: number };
      chapters: { pages: unknown[] }[];
    };
    expect(info.pageSize.width).toBe(210);
    expect(info.chapters.map((c) => c.pages.length)).toEqual([8, 7, 7]);
    expect((await run(['add-asset', 'fresh.cbpm', ART, '--in-place'])).code).toBe(0);
    const assets = JSON.parse((await run(['query', 'fresh.cbpm', 'listAssets'])).out) as unknown;
    expect(assets).toMatchObject([{ name: 'icon-192', width: 192, height: 192, uses: 0 }]);
    expect(await run(['query', 'fresh.cbpm', 'addPages'])).toMatchObject({
      code: 2,
      err: expect.stringMatching(/use "apply"/),
    });
    expect((await run(['new', 'fresh'])).code).toBe(2);
    expect((await run(['new', 'x', '--preset', 'nope'])).err).toContain('us-comic');
    expect((await run(['new', 'x', '--pages', 'many'])).err).toContain('whole number');
  });

  it('lists templates and methods, and explains what it cannot do', async () => {
    expect((await run(['templates'])).out).toContain('grid-2x3');
    expect((await run(['methods', 'splitPanel'])).out).toContain('"ratio"');
    expect(await run(['render', 'sample.cbpm'])).toMatchObject({
      code: 2,
      err: expect.stringMatching(/browser/),
    });
    expect(await run(['bogus'])).toMatchObject({ code: 2, err: expect.stringMatching(/Unknown command/) });
    expect((await run(['help'])).out).toContain('comic apply');
  });

  it('opens its fixture at the current schema', async () => {
    expect((await readContents(SAMPLE)).project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('runs as a bundled program', async () => {
    const program = await buildTool('cli', dir);
    const { stdout } = await new Promise<{ stdout: string }>((done, fail) =>
      execFile(process.execPath, [program, 'validate', SAMPLE], (err, stdout) =>
        err ? fail(err) : done({ stdout }),
      ),
    );
    expect(stdout).toContain('The file is fine');
  }, 60_000);
});
