import { describe, expect, it } from 'vitest';
import { DocumentStore, deleteExportPreset, saveExportPreset, setPageTitle } from '@core/commands';
import {
  DEFAULT_EXPORT_SETTINGS,
  expandName,
  exportFiles,
  safeFileName,
  scopePageIds,
  uniqueName,
  type NameContext,
} from '@core/export';
import {
  CURRENT_SCHEMA_VERSION,
  createProject,
  loadProject,
  orderedPageIds,
  type ChapterId,
} from '@core/model';

const ctx: NameContext = {
  project: 'Night Shift',
  chapter: 'Rooftops',
  chapterNo: 2,
  page: 3,
  pageNo: 11,
  title: 'Splash',
  date: '2026-12-08',
};

describe('file names', () => {
  it('fills in tokens, with optional zero padding', () => {
    expect(expandName('{project}_{chapterNo}-{page} {title} {date}', ctx)).toBe(
      'Night Shift_2-3 Splash 2026-12-08',
    );
    expect(expandName('{pageNo}', ctx, { chapterNo: 2, page: 2, pageNo: 3 })).toBe('011');
    expect(expandName('{nope}', ctx)).toBe('{nope}');
  });

  it('makes names safe for every file system and unique in a folder', () => {
    expect(safeFileName('a/b\\c:d*e?"f"<g>|h')).toBe('a-b-c-d-e--f--g--h');
    expect(safeFileName('  spaced   out. ')).toBe('spaced out');
    expect(safeFileName('', 'page-1')).toBe('page-1');
    expect(safeFileName('CON')).toBe('CON_');
    const taken = new Set<string>();
    expect(['Page', 'page', 'Page'].map((n) => uniqueName(n, 'png', taken))).toEqual([
      'Page.png',
      'page (2).png',
      'Page (3).png',
    ]);
  });
});

describe('export plan', () => {
  const setup = () => {
    const store = new DocumentStore(createProject({ name: 'Night Shift', chapters: 2, pagesPerChapter: 3 }));
    return { store, project: () => store.project };
  };

  it('lists the pages of a scope in reading order', () => {
    const { project } = setup();
    const all = orderedPageIds(project());
    expect(scopePageIds(project(), { kind: 'project' })).toEqual(all);
    expect(scopePageIds(project(), { kind: 'pages', pageIds: [all[4]!, all[1]!] })).toEqual([all[1], all[4]]);
    const second = project().chapters[1]!.id as ChapterId;
    expect(scopePageIds(project(), { kind: 'chapters', chapterIds: [second] })).toEqual(all.slice(3));
  });

  it('names files from the template, in chapter folders when asked', () => {
    const { store, project } = setup();
    const all = orderedPageIds(project());
    store.run(setPageTitle, { pageId: all[0]!, title: 'Cover: front' });
    const flat = exportFiles(project(), { kind: 'project' }, DEFAULT_EXPORT_SETTINGS, new Date(2026, 11, 8));
    expect(flat.map((f) => f.path)).toEqual([
      'Night Shift_001.png',
      'Night Shift_002.png',
      'Night Shift_003.png',
      'Night Shift_004.png',
      'Night Shift_005.png',
      'Night Shift_006.png',
    ]);
    const foldered = exportFiles(
      project(),
      { kind: 'project' },
      { ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', nameTemplate: '{page} {title}', chapterFolders: true },
    );
    expect(foldered.slice(0, 2).map((f) => f.path)).toEqual([
      '01 Chapter 1/01 Cover- front.jpg',
      '01 Chapter 1/02.jpg',
    ]);
    expect(foldered[3]!.path).toBe('02 Chapter 2/01.jpg');
    // The same name twice in a folder gets a number.
    const same = exportFiles(
      project(),
      { kind: 'project' },
      { ...DEFAULT_EXPORT_SETTINGS, nameTemplate: 'page' },
    );
    expect(same.map((f) => f.name).slice(0, 3)).toEqual(['page.png', 'page (2).png', 'page (3).png']);
  });

  it('saves, replaces and deletes presets in the document', () => {
    const { store, project } = setup();
    const { id } = store.run(saveExportPreset, {
      name: 'Webtoon',
      settings: { ...DEFAULT_EXPORT_SETTINGS, dpi: 72 },
    });
    store.run(saveExportPreset, { name: 'webtoon', settings: { ...DEFAULT_EXPORT_SETTINGS, dpi: 96 } });
    expect(project().exportPresets).toEqual([
      { id, name: 'webtoon', settings: { ...DEFAULT_EXPORT_SETTINGS, dpi: 96 } },
    ]);
    store.run(deleteExportPreset, { id });
    expect(project().exportPresets).toEqual([]);
    store.undo();
    expect(project().exportPresets).toHaveLength(1);
  });

  it('adds export presets to schema 10 projects', () => {
    const old = JSON.parse(JSON.stringify({ ...createProject({ name: 'Old' }), schemaVersion: 10 }));
    delete old.exportPresets;
    const loaded = loadProject(old);
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.exportPresets).toEqual([]);
  });
});
