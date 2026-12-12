import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DocumentStore, CommandError, importProjectFile } from '@core/commands';
import { subsetProject } from '@core/files';
import {
  createBalloonElement,
  createImageFill,
  createProject,
  loadProject,
  orderedPageIds,
  type AssetId,
  type AssetRef,
  type Project,
} from '@core/model';
import { CbpmError, readCbpm, writeCbpm } from '@services/files/cbpm';
import { sha256Hex } from '@services/storage/assets';

const enc = new TextEncoder();

async function stored(text: string, mime: string) {
  const data = enc.encode(text);
  const hash = await sha256Hex(data.buffer as ArrayBuffer);
  return { hash, blob: new Blob([data], { type: mime }) };
}

function assetRef(id: string, hash: string, name: string): AssetRef {
  return {
    id: id as AssetId,
    hash,
    name,
    mime: 'image/png',
    bytes: 10,
    width: 400,
    height: 600,
    hasAlpha: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

/**
 * Two chapters of two pages. Page 1 has an image in its first panel and a
 * balloon in a custom style and an uploaded font; chapter 2 uses nothing.
 */
async function fixture() {
  const art = await stored('panel art', 'image/png');
  const spare = await stored('unused art', 'image/png');
  const font = await stored('font bytes', 'font/ttf');
  const project = createProject({ name: 'Night Shift', chapters: 2, pagesPerChapter: 2 });
  project.assets = {
    ast_art000000001: assetRef('ast_art000000001', art.hash, 'art.png'),
    ast_spare0000001: assetRef('ast_spare0000001', spare.hash, 'spare.png'),
  };
  project.fonts.push({
    id: 'fnt_komika000001',
    family: 'Komika',
    source: 'user',
    hash: font.hash,
    mime: 'font/ttf',
  });
  project.textStyles.push({
    id: 'tst_whisper00001',
    name: 'Whisper',
    style: { ...project.textStyles[0]!.style, fontFamily: 'Komika' },
  });
  const firstId = orderedPageIds(project)[0]!;
  const first = project.pages[firstId]!;
  first.layout.panels[0]!.fill = { type: 'image', image: createImageFill('ast_art000000001' as AssetId) };
  const balloon = createBalloonElement({ x: 20, y: 20, width: 40, height: 20 }, 'Who goes there?');
  balloon.style.fontFamily = 'Komika';
  balloon.styleId = 'tst_whisper00001';
  first.elements.push(balloon);
  const blobs = new Map([art, spare, font].map((f) => [f.hash, f.blob]));
  return { project: loadProject(project), blobs, art, spare, font };
}

/** Replaces every generated id by its order of appearance, so documents can be compared "modulo ids". */
function normalizeIds(value: unknown): unknown {
  const seen = new Map<string, string>();
  return JSON.parse(
    JSON.stringify(value).replace(/"((?:pg|nd|ed|pnl|el|adj|chp)_[0-9A-Za-z]{12})"/g, (_, id: string) => {
      if (!seen.has(id)) seen.set(id, `#${seen.size}`);
      return `"${seen.get(id)}"`;
    }),
  );
}

describe('.cbpm files', () => {
  it('round-trips a whole project with its images and fonts', async () => {
    const { project, blobs, art, spare, font } = await fixture();
    const now = new Date('2026-12-08T10:00:00Z');
    const cover = new Blob([enc.encode('png')], { type: 'image/png' });
    const written = await writeCbpm(project, { kind: 'project' }, async (h) => blobs.get(h), { cover, now });
    expect(written.missing).toEqual([]);
    expect(written.manifest).toMatchObject({
      format: 'cbpm',
      formatVersion: 1,
      scope: 'project',
      created: now.toISOString(),
      name: 'Night Shift',
      pageCount: 4,
    });

    const read = await readCbpm(written.blob);
    expect(read.project).toEqual(project);
    expect(read.files.size).toBe(3);
    expect(await read.files.get(art.hash)!.text()).toBe('panel art');
    expect(read.files.get(font.hash)!.type).toBe('font/ttf');
    expect(await read.cover!.text()).toBe('png');

    const zip = await JSZip.loadAsync(written.blob);
    const paths = Object.values(zip.files).flatMap((f) => (f.dir ? [] : [f.name]));
    expect(paths.sort()).toEqual(
      [
        'manifest.json',
        'project.json',
        `assets/${art.hash}.png`,
        `assets/${spare.hash}.png`,
        `fonts/${font.hash}.ttf`,
        'thumbnails/cover.png',
      ].sort(),
    );
  });

  it('keeps only what chosen chapters use', async () => {
    const { project, blobs, art, font } = await fixture();
    const [c1, c2] = project.chapters;
    const cut = subsetProject(project, { kind: 'chapters', chapterIds: [c2!.id] });
    expect(cut.scope).toBe('chapters');
    expect(cut.project.chapters.map((c) => c.id)).toEqual([c2!.id]);
    expect(Object.keys(cut.project.pages)).toHaveLength(2);
    expect(cut.project.assets).toEqual({});
    expect(cut.project.fonts.some((f) => f.source === 'user')).toBe(false);

    const written = await writeCbpm(project, { kind: 'chapters', chapterIds: [c1!.id] }, async (h) =>
      blobs.get(h),
    );
    expect(written.manifest.pageCount).toBe(2);
    expect(written.manifest.files.map((f) => f.hash).sort()).toEqual([art.hash, font.hash].sort());
    const read = await readCbpm(written.blob);
    expect(Object.keys(read.project.assets)).toEqual(['ast_art000000001']);
  });

  it('notes stored files it cannot find instead of failing', async () => {
    const { project, blobs, art } = await fixture();
    blobs.delete(art.hash);
    const written = await writeCbpm(project, { kind: 'project' }, async (h) => blobs.get(h));
    expect(written.missing).toEqual([art.hash]);
    expect((await readCbpm(written.blob)).files.has(art.hash)).toBe(false);
  });

  it('migrates documents saved with an older schema', async () => {
    const { project } = await fixture();
    const old = structuredClone(project) as Record<string, unknown>;
    old.schemaVersion = 11;
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest({ schemaVersion: 11 })));
    zip.file('project.json', JSON.stringify(old));
    const read = await readCbpm(await zip.generateAsync({ type: 'blob' }));
    expect(read.project.schemaVersion).toBe(project.schemaVersion);
    expect(orderedPageIds(read.project)).toEqual(orderedPageIds(project));
  });

  it('says clearly why a file cannot be opened', async () => {
    const code = async (blob: Blob) => {
      try {
        await readCbpm(blob);
        return 'opened';
      } catch (err) {
        return err instanceof CbpmError ? err.code : String(err);
      }
    };
    const zipOf = async (files: Record<string, string>) => {
      const zip = new JSZip();
      for (const [path, text] of Object.entries(files)) zip.file(path, text);
      return zip.generateAsync({ type: 'blob' });
    };
    const { project } = await fixture();
    expect(await code(new Blob(['hello']))).toBe('notCbpm');
    expect(await code(await zipOf({ 'readme.txt': 'hi' }))).toBe('notCbpm');
    expect(await code(await zipOf({ 'manifest.json': '{"format":"other"}' }))).toBe('notCbpm');
    expect(
      await code(await zipOf({ 'manifest.json': JSON.stringify(manifest({ formatVersion: 99 })) })),
    ).toBe('newer');
    expect(
      await code(
        await zipOf({
          'manifest.json': JSON.stringify(manifest()),
          'project.json': JSON.stringify({ ...project, schemaVersion: 999 }),
        }),
      ),
    ).toBe('newer');
    expect(
      await code(await zipOf({ 'manifest.json': JSON.stringify(manifest()), 'project.json': '{"x":' })),
    ).toBe('damaged');
    expect(await code(await zipOf({ 'manifest.json': JSON.stringify(manifest()) }))).toBe('damaged');
    expect(await code(await zipOf({ 'manifest.json': '{"format":"cbpm","formatVersion":1}' }))).toBe(
      'damaged',
    );
  });
});

function manifest(patch: Record<string, unknown> = {}) {
  return {
    format: 'cbpm',
    formatVersion: 1,
    appVersion: '0.1.0',
    schemaVersion: 12,
    scope: 'project',
    created: '2026-12-08T10:00:00.000Z',
    name: 'Old',
    pageCount: 4,
    files: [],
    ...patch,
  };
}

describe('importing pages from a file', () => {
  it('adds the chapters with new ids, equal to the originals apart from ids', async () => {
    const { project: source } = await fixture();
    const target = createProject({ name: 'Anthology', chapters: 1, pagesPerChapter: 1 });
    const store = new DocumentStore(target);
    const result = store.run(importProjectFile, { source, into: { kind: 'newChapters' } });
    const p = store.project;
    expect(p.chapters).toHaveLength(3);
    expect(result.chapterIds).toEqual(p.chapters.slice(1).map((c) => c.id));
    expect(result.pageIds).toHaveLength(4);
    for (const id of result.pageIds) expect(source.pages[id as never]).toBeUndefined();
    expect(p.chapters.slice(1).map((c) => c.title)).toEqual(source.chapters.map((c) => c.title));

    const imported = result.pageIds.map((id) => p.pages[id as never]);
    const originals = orderedPageIds(source).map((id) => source.pages[id]);
    expect(normalizeIds(imported)).toEqual(normalizeIds(originals));
    expect(p.assets.ast_art000000001).toEqual(source.assets.ast_art000000001);
    expect(p.assets.ast_spare0000001).toBeUndefined();
    expect(p.fonts.find((f) => f.family === 'Komika')).toBeDefined();
    expect(p.textStyles.find((s) => s.id === 'tst_whisper00001')).toBeDefined();

    store.undo();
    expect(store.project).toEqual(target);
  });

  it('reuses images, fonts and styles the project already has', async () => {
    const { project: source, art, font } = await fixture();
    const target = createProject({ name: 'Anthology' });
    // Same art under another id; another image under the incoming id.
    const other = await stored('other art', 'image/png');
    target.assets = {
      ast_mine00000001: assetRef('ast_mine00000001', art.hash, 'mine.png'),
      ast_art000000001: assetRef('ast_art000000001', other.hash, 'other.png'),
    };
    target.fonts.push({ id: 'fnt_mykomika0001', family: 'Komika', source: 'user', hash: font.hash });
    target.textStyles.push({ id: 'tst_soft00000001', name: 'whisper', style: target.textStyles[0]!.style });
    const store = new DocumentStore(loadProject(target));
    const { pageIds } = store.run(importProjectFile, {
      source,
      chapterIds: [source.chapters[0]!.id],
      into: { kind: 'newChapters' },
    });
    const p = store.project;
    expect(Object.keys(p.assets).sort()).toEqual(['ast_art000000001', 'ast_mine00000001']);
    const page = p.pages[pageIds[0] as never]!;
    const fill = page.layout.panels[0]!.fill;
    expect(fill.type === 'image' && fill.image.assetId).toBe('ast_mine00000001');
    expect(p.fonts.filter((f) => f.family === 'Komika')).toHaveLength(1);
    expect(p.textStyles.some((s) => s.id === 'tst_whisper00001')).toBe(false);
    const balloon = page.elements.find((e) => e.type === 'balloon');
    expect(balloon?.type === 'balloon' && balloon.styleId).toBe('tst_soft00000001');
  });

  it('gives an incoming image a new id when its id is taken by different art', async () => {
    const { project: source } = await fixture();
    const target = createProject({ name: 'Anthology' });
    const other = await stored('other art', 'image/png');
    target.assets = { ast_art000000001: assetRef('ast_art000000001', other.hash, 'other.png') };
    const store = new DocumentStore(loadProject(target));
    const { pageIds } = store.run(importProjectFile, {
      source,
      chapterIds: [source.chapters[0]!.id],
      into: { kind: 'newChapters' },
    });
    const p = store.project;
    const ids = Object.keys(p.assets);
    expect(ids).toHaveLength(2);
    const fresh = ids.find((id) => id !== 'ast_art000000001')!;
    expect(p.assets[fresh as AssetId]!.hash).toBe(source.assets.ast_art000000001!.hash);
    const fill = p.pages[pageIds[0] as never]!.layout.panels[0]!.fill;
    expect(fill.type === 'image' && fill.image.assetId).toBe(fresh);
  });

  it('inserts pages into a chapter at a position and fits them to the page size', async () => {
    const { project: source } = await fixture();
    const target: Project = createProject({ name: 'Manga', chapters: 1, pagesPerChapter: 3 });
    target.settings = { ...target.settings, width: target.settings.width * 0.8, presetId: undefined };
    const store = new DocumentStore(loadProject(target));
    const chapter = store.project.chapters[0]!;
    const before = [...chapter.pageIds];
    const result = store.run(importProjectFile, {
      source,
      chapterIds: [source.chapters[1]!.id],
      into: { kind: 'chapter', chapterId: chapter.id, index: 1 },
    });
    expect(result.chapterIds).toEqual([]);
    expect(result.resized).toBe(true);
    const after = store.project.chapters[0]!.pageIds;
    expect(after).toEqual([before[0], ...result.pageIds, before[1], before[2]]);
    expect(store.project.chapters).toHaveLength(1);
  });

  it('refuses a file with no pages to bring in', async () => {
    const { project: source } = await fixture();
    const store = new DocumentStore(createProject({ name: 'Empty' }));
    expect(() =>
      store.run(importProjectFile, { source, chapterIds: [], into: { kind: 'newChapters' } }),
    ).toThrow(CommandError);
  });
});
