import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber } from 'pdf-lib';
import {
  DEFAULT_EXPORT_SETTINGS,
  comicInfoXml,
  documentFileName,
  documentPages,
  pdfLayout,
  MARK_GAP,
  MARK_LENGTH,
} from '@core/export';
import { CURRENT_SCHEMA_VERSION, createProject, loadProject, mmToPt } from '@core/model';
import { buildPdfNow } from '@services/export/pdfTask';

const settings = { width: 100, height: 150, bleed: 3 };
const base = {
  settings,
  includeBleed: false,
  cropMarks: false,
  spreads: false,
  direction: 'ltr' as const,
  chapters: [],
};
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 4);

describe('PDF layout', () => {
  it('sizes sheets to the trim, with bleed and room for crop marks', () => {
    const plain = pdfLayout({ ...base, pageCount: 2 }).sheets;
    expect(plain).toHaveLength(2);
    close(plain[0]!.width, mmToPt(100));
    expect(plain[0]!.trimBox).toEqual(plain[0]!.bleedBox);

    const bled = pdfLayout({ ...base, includeBleed: true, pageCount: 1 }).sheets[0]!;
    close(bled.width, mmToPt(106));
    close(bled.trimBox.x, mmToPt(3));
    close(bled.bleedBox.x, 0);
    close(bled.images[0]!.box.width, mmToPt(106));

    const marked = pdfLayout({ ...base, includeBleed: true, cropMarks: true, pageCount: 1 }).sheets[0]!;
    const margin = 3 + MARK_GAP + MARK_LENGTH + 1;
    close(marked.width, mmToPt(100 + 2 * margin));
    expect(marked.marks).toHaveLength(8);
    // The first mark starts outside the bleed.
    const [x1, , x2] = marked.marks[0]!;
    close(x1, mmToPt(margin - 3 - MARK_GAP));
    close(x2, mmToPt(margin - 3 - MARK_GAP - MARK_LENGTH));
  });

  it('pairs facing pages after a lone cover, right to left for manga, cut at the fold', () => {
    const ltr = pdfLayout({ ...base, includeBleed: true, cropMarks: true, spreads: true, pageCount: 4 });
    expect(ltr.sheets.map((s) => s.images.map((i) => i.page))).toEqual([[0], [1, 2], [3]]);
    const spread = ltr.sheets[1]!;
    close(spread.trimBox.width, mmToPt(200));
    expect(spread.marks).toHaveLength(10);
    const [left, right] = spread.images;
    close(left!.clip!.x + left!.clip!.width, spread.trimBox.x + mmToPt(100));
    close(right!.clip!.x, spread.trimBox.x + mmToPt(100));
    const rtl = pdfLayout({ ...base, spreads: true, direction: 'rtl', pageCount: 3 });
    expect(rtl.sheets[1]!.images.map((i) => i.page)).toEqual([2, 1]);
  });

  it('bookmarks chapters on the sheet holding their first page', () => {
    const layout = pdfLayout({
      ...base,
      spreads: true,
      pageCount: 5,
      chapters: [
        { title: 'One', firstPage: 0 },
        { title: 'Two', firstPage: 3 },
      ],
    });
    expect(layout.outline).toEqual([
      { title: 'One', sheet: 0 },
      { title: 'Two', sheet: 2 },
    ]);
  });
});

describe('PDF file', () => {
  // A 1 × 1 PNG.
  const png = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
    (c) => c.charCodeAt(0),
  ).buffer;

  it('has the page boxes, metadata and chapter bookmarks', async () => {
    const layout = pdfLayout({
      ...base,
      includeBleed: true,
      cropMarks: true,
      pageCount: 2,
      chapters: [
        { title: 'Night', firstPage: 0 },
        { title: 'Día', firstPage: 1 },
      ],
    });
    const date = '2026-12-08T10:00:00.000Z';
    const images = [
      { data: png, type: 'png' as const },
      { data: png, type: 'png' as const },
    ];
    const bytes = await buildPdfNow({ layout, title: 'Night Shift', author: 'Sam', date }, images);
    const again = await buildPdfNow({ layout, title: 'Night Shift', author: 'Sam', date }, images);
    expect(Buffer.from(again).equals(Buffer.from(bytes))).toBe(true);

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getTitle()).toBe('Night Shift');
    expect(pdf.getAuthor()).toBe('Sam');
    const page = pdf.getPage(0);
    const trim = page.getTrimBox();
    close(trim.width, mmToPt(100));
    close(page.getBleedBox().width, mmToPt(106));
    const outlines = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict);
    expect(outlines.lookup(PDFName.of('Count'), PDFNumber).asNumber()).toBe(2);
    const first = outlines.lookup(PDFName.of('First'), PDFDict);
    const dest = first.lookup(PDFName.of('Dest'), PDFArray);
    expect(dest.get(0)).toBe(page.ref);
  });
});

describe('CBZ and document names', () => {
  it('writes ComicInfo.xml with escaped text, the cover and chapter bookmarks', () => {
    const xml = comicInfoXml({
      title: 'Cats & <Dogs>',
      series: 'Cats & <Dogs>',
      writer: 'Sam "Ink"',
      direction: 'rtl',
      date: '2026-12-08',
      pages: [
        { width: 100, height: 150, bookmark: 'One' },
        { width: 100, height: 150 },
      ],
    });
    expect(xml).toContain('<Title>Cats &amp; &lt;Dogs&gt;</Title>');
    expect(xml).toContain('<Writer>Sam &quot;Ink&quot;</Writer>');
    expect(xml).toContain('<Manga>YesAndRightToLeft</Manga>');
    expect(xml).toContain('<PageCount>2</PageCount>');
    expect(xml).toContain(
      '<Page Image="0" Type="FrontCover" Bookmark="One" ImageWidth="100" ImageHeight="150" />',
    );
    expect(xml).toContain('<Month>12</Month>');
  });

  it('numbers archive entries in reading order and names the file', () => {
    const project = createProject({ name: 'Night: Shift', chapters: 2, pagesPerChapter: 2 });
    const pages = documentPages(project, { kind: 'project' }, { pageImage: 'jpeg', chapterFolders: true });
    expect(pages.map((p) => [p.path, p.chapterStart])).toEqual([
      ['01 Chapter 1/001.jpg', 'Chapter 1'],
      ['01 Chapter 1/002.jpg', null],
      ['02 Chapter 2/003.jpg', 'Chapter 2'],
      ['02 Chapter 2/004.jpg', null],
    ]);
    const second = project.chapters[1]!.id;
    expect(
      documentFileName(
        project,
        { kind: 'chapters', chapterIds: [second] },
        {
          format: 'cbz',
          documentName: '{project} - {chapter} {date}',
        },
        new Date(2026, 11, 8),
      ),
    ).toBe('Night- Shift - Chapter 2 2026-12-08.cbz');
    expect(documentFileName(project, { kind: 'project' }, DEFAULT_EXPORT_SETTINGS)).toBe('Night- Shift.png');
  });

  it('adds PDF and CBZ options to schema 11 presets', () => {
    const project = createProject({ name: 'Old' });
    const old = JSON.parse(JSON.stringify({ ...project, schemaVersion: 11 }));
    const { pageImage, cropMarks, spreads, author, documentName, ...settings11 } = DEFAULT_EXPORT_SETTINGS;
    void [pageImage, cropMarks, spreads, author, documentName];
    old.exportPresets = [{ id: 'exp_old1', name: 'Old', settings: settings11 }];
    const loaded = loadProject(old);
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.exportPresets[0]!.settings).toEqual(DEFAULT_EXPORT_SETTINGS);
  });
});
