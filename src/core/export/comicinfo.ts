/**
 * ComicInfo.xml, the metadata file comic readers look for inside a CBZ
 * (the Anansi project schema 2.0).
 */
export interface ComicInfoPage {
  width: number;
  height: number;
  /** Chapter title on the chapter's first page. */
  bookmark?: string;
}

export interface ComicInfo {
  title: string;
  series: string;
  writer?: string;
  /** Reading direction: right-to-left books are marked as manga. */
  direction: 'ltr' | 'rtl';
  pages: ComicInfoPage[];
  /** YYYY-MM-DD. */
  date?: string;
}

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function comicInfoXml(info: ComicInfo): string {
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">',
    `  <Title>${escape(info.title)}</Title>`,
    `  <Series>${escape(info.series)}</Series>`,
  ];
  if (info.writer?.trim()) lines.push(`  <Writer>${escape(info.writer.trim())}</Writer>`);
  if (info.date) {
    const [y, m, d] = info.date.split('-');
    lines.push(`  <Year>${Number(y)}</Year>`, `  <Month>${Number(m)}</Month>`, `  <Day>${Number(d)}</Day>`);
  }
  lines.push(`  <PageCount>${info.pages.length}</PageCount>`);
  lines.push(`  <Manga>${info.direction === 'rtl' ? 'YesAndRightToLeft' : 'No'}</Manga>`);
  lines.push('  <Pages>');
  info.pages.forEach((p, i) => {
    const attrs = [`Image="${i}"`];
    if (i === 0) attrs.push('Type="FrontCover"');
    if (p.bookmark) attrs.push(`Bookmark="${escape(p.bookmark)}"`);
    attrs.push(`ImageWidth="${p.width}"`, `ImageHeight="${p.height}"`);
    lines.push(`    <Page ${attrs.join(' ')} />`);
  });
  lines.push('  </Pages>', '</ComicInfo>', '');
  return lines.join('\n');
}
