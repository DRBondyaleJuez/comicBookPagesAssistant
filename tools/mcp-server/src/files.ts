/** File mode: the comic is a .cbpm on disk, saved after every change. */
import { copyFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { ApiError, METHODS, type Api, type BatchStep, type MethodName } from '@core/api';
import { createProject, getPreset, settingsFromPreset } from '@core/model';
import { CbpmDocument } from '../../shared/cbpmDocument';

const stamp = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate(), '-', d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => (typeof n === 'number' ? String(n).padStart(2, '0') : n))
    .join('');

export class FileComic {
  private readonly api: Api;
  private backup: string | null = null;
  /** Changes wait for each other, so saves never overlap. */
  private chain: Promise<unknown> = Promise.resolve();

  private constructor(
    readonly path: string,
    private readonly doc: CbpmDocument,
    private modified: number,
  ) {
    this.api = doc.api('agent', { folder: dirname(path) });
  }

  static async open(path: string): Promise<FileComic> {
    const doc = await CbpmDocument.open(path);
    return new FileComic(path, doc, (await stat(path)).mtimeMs);
  }

  static async create(
    path: string,
    options: { name?: string; preset?: string; chapters?: number; pagesPerChapter?: number },
  ): Promise<FileComic> {
    if (await stat(path).catch(() => null)) {
      throw new ApiError(
        'exists',
        `${path} already exists`,
        'Open it with open_project, or choose another name.',
      );
    }
    const preset = getPreset(options.preset ?? 'us-comic');
    if (!preset) throw new ApiError('not-found', `There is no page preset called "${options.preset}"`);
    const doc = new CbpmDocument(
      createProject({
        name: options.name ?? basename(path, extname(path)),
        settings: settingsFromPreset(preset),
        chapters: options.chapters ?? 1,
        pagesPerChapter: options.pagesPerChapter ?? 1,
      }),
    );
    await doc.save(path);
    return new FileComic(path, doc, (await stat(path)).mtimeMs);
  }

  /** Runs something and saves the file if it changed the comic; undoes it if the save fails. */
  private run(work: () => Promise<unknown>): Promise<unknown> {
    const next = this.chain.then(async () => {
      const { store } = this.doc;
      const before = store.project;
      const { index } = store.history;
      const result = await work();
      if (store.project === before) return result;
      try {
        await this.save();
      } catch (err) {
        store.jumpTo(index);
        throw err;
      }
      return result;
    });
    this.chain = next.catch(() => {});
    return next;
  }

  private async save() {
    const now = (await stat(this.path).catch(() => null))?.mtimeMs;
    if (now !== undefined && now !== this.modified) {
      throw new ApiError(
        'changed-on-disk',
        `${basename(this.path)} was changed by another program`,
        'Open it again with open_project to work on the new version.',
      );
    }
    // The comic as it was before this session, kept beside it.
    if (!this.backup && now !== undefined) {
      const ext = extname(this.path);
      const name = `${basename(this.path, ext)}.before-agent-${stamp(new Date())}${ext}`;
      const backup = join(dirname(this.path), name);
      await copyFile(this.path, backup);
      this.backup = backup;
    }
    await this.doc.save(this.path);
    this.modified = (await stat(this.path)).mtimeMs;
  }

  call(method: string, input: unknown): Promise<unknown> {
    if (method === 'listProjects') return this.siblings();
    if (method in METHODS && METHODS[method as MethodName].kind === 'query')
      return this.api.call(method, input);
    return this.run(() => this.api.call(method, input));
  }

  batch(steps: readonly BatchStep[], label?: string): Promise<unknown> {
    return this.run(() => this.api.batch(steps, label));
  }

  private async siblings() {
    const folder = dirname(this.path);
    const names = (await readdir(folder)).filter((n) => /\.cbpm$/i.test(n)).sort();
    return names.map((name) => ({ path: join(folder, name), open: join(folder, name) === this.path }));
  }
}
