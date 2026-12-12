/** A .cbpm file opened in Node: the document, its stored files, and the automation API on top. */
import { createHash } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createApi, type Api, type ApiHost, type StoredImage } from '@core/api';
import { DocumentStore, type CommandSource } from '@core/commands';
import { pageContentKey } from '@core/metrics';
import { orderedPageIds, type Project } from '@core/model';
import { readCbpm, writeCbpm, type CbpmContents } from '@services/files/cbpm';
import { loadImage } from './images';

export const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

/** The first page's contents, to know whether the saved cover still shows it. */
function coverKey(project: Project): string {
  const first = orderedPageIds(project)[0];
  return first ? pageContentKey(project, first) : '';
}

export class CbpmDocument {
  readonly store: DocumentStore;
  private readonly files: Map<string, Blob>;
  private readonly cover: Blob | null;
  private readonly coverKey: string;

  constructor(project: Project, contents?: Pick<CbpmContents, 'files' | 'cover'>) {
    this.store = new DocumentStore(project);
    this.files = contents?.files ?? new Map<string, Blob>();
    this.cover = contents?.cover ?? null;
    this.coverKey = coverKey(project);
  }

  static async open(path: string): Promise<CbpmDocument> {
    const contents = await readContents(path);
    return new CbpmDocument(contents.project, contents);
  }

  get project(): Project {
    return this.store.project;
  }

  /** What the API needs here: the document and a place for images. There is nothing to draw with. */
  host(source: CommandSource, options: { folder?: string } = {}): ApiHost {
    return {
      source,
      store: () => this.store,
      storeImage: async (from, name): Promise<StoredImage> => {
        const { data, mime, width, height, hasAlpha, name: fileName } = await loadImage(from, options.folder);
        const hash = sha256(data);
        this.files.set(hash, new Blob([data], { type: mime }));
        return { hash, name: name ?? fileName, mime, bytes: data.byteLength, width, height, hasAlpha };
      },
    };
  }

  api(source: CommandSource, options?: { folder?: string }): Api {
    return createApi(this.host(source, options));
  }

  /** Writes the file, replacing it only once the new one is complete. */
  async save(path: string): Promise<{ bytes: number; missing: string[] }> {
    const cover = this.cover && this.coverKey === coverKey(this.project) ? this.cover : null;
    const { blob, missing } = await writeCbpm(
      this.project,
      { kind: 'project' },
      (hash) => Promise.resolve(this.files.get(hash)),
      { cover },
    );
    const part = `${path}.${process.pid}.part`;
    try {
      await writeFile(part, new Uint8Array(await blob.arrayBuffer()));
      await rename(part, path);
    } finally {
      await rm(part, { force: true });
    }
    return { bytes: blob.size, missing };
  }
}

export async function readContents(path: string): Promise<CbpmContents> {
  let data: Buffer;
  try {
    data = await readFile(path);
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    throw new Error(code === 'ENOENT' ? `There is no file at ${path}` : `${path} cannot be read`, {
      cause: err,
    });
  }
  return readCbpm(new Blob([new Uint8Array(data)]));
}
