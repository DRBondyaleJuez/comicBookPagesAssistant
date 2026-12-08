import {
  PDFDocument,
  PDFHexString,
  PDFName,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFImage,
  type PDFRef,
} from 'pdf-lib';
import { MARK_WIDTH, type PdfLayout } from '@core/export';

export interface PdfSpec {
  layout: PdfLayout;
  title: string;
  author: string;
  /** ISO time stamped into the file (fixed in tests for identical output). */
  date: string;
}

export interface PdfPageImage {
  data: ArrayBuffer;
  type: 'jpeg' | 'png';
}

const APP = 'Comic Book Panel Manager';

/** Builds a print PDF from page images placed as the layout says. */
export async function buildPdfNow(spec: PdfSpec, images: readonly PdfPageImage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const date = new Date(spec.date);
  doc.setTitle(spec.title, { showInWindowTitleBar: true });
  if (spec.author.trim()) doc.setAuthor(spec.author.trim());
  doc.setCreator(APP);
  doc.setProducer(`${APP} (pdf-lib)`);
  doc.setCreationDate(date);
  doc.setModificationDate(date);

  const embedded = new Map<number, PDFImage>();
  const imageOf = async (index: number) => {
    let image = embedded.get(index);
    if (!image) {
      const src = images[index];
      if (!src) throw new Error(`Missing page image ${index + 1}`);
      image = src.type === 'jpeg' ? await doc.embedJpg(src.data) : await doc.embedPng(src.data);
      embedded.set(index, image);
    }
    return image;
  };

  for (const sheet of spec.layout.sheets) {
    const page = doc.addPage([sheet.width, sheet.height]);
    const t = sheet.trimBox;
    const b = sheet.bleedBox;
    page.setTrimBox(t.x, t.y, t.width, t.height);
    page.setBleedBox(b.x, b.y, b.width, b.height);
    for (const placed of sheet.images) {
      const image = await imageOf(placed.page);
      if (placed.clip) {
        const c = placed.clip;
        page.pushOperators(pushGraphicsState(), rectangle(c.x, c.y, c.width, c.height), clip(), endPath());
      }
      page.drawImage(image, placed.box);
      if (placed.clip) page.pushOperators(popGraphicsState());
    }
    for (const [x1, y1, x2, y2] of sheet.marks) {
      page.drawLine({
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
        thickness: MARK_WIDTH,
        color: rgb(0, 0, 0),
      });
    }
  }

  // Chapter bookmarks.
  const outline = spec.layout.outline;
  if (outline.length) {
    const ctx = doc.context;
    const root = ctx.nextRef();
    const refs: PDFRef[] = outline.map(() => ctx.nextRef());
    outline.forEach((item, i) => {
      const target = doc.getPage(item.sheet);
      const entry = ctx.obj({
        Title: PDFHexString.fromText(item.title),
        Parent: root,
        Dest: [target.ref, PDFName.of('XYZ'), null, null, null],
      });
      if (i > 0) entry.set(PDFName.of('Prev'), refs[i - 1]!);
      if (i < refs.length - 1) entry.set(PDFName.of('Next'), refs[i + 1]!);
      ctx.assign(refs[i]!, entry);
    });
    ctx.assign(
      root,
      ctx.obj({ Type: 'Outlines', First: refs[0]!, Last: refs[refs.length - 1]!, Count: refs.length }),
    );
    doc.catalog.set(PDFName.of('Outlines'), root);
    doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  }
  return doc.save({ useObjectStreams: true });
}
