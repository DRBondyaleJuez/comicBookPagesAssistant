/**
 * File names from templates: {project} {chapter} {chapterNo} {page} {pageNo}
 * {title} {date}. Names are made safe for every file system and kept unique
 * within their folder.
 */
export const NAME_TOKENS = [
  { token: 'project', label: 'Project name' },
  { token: 'chapter', label: 'Chapter title' },
  { token: 'chapterNo', label: 'Chapter number' },
  { token: 'page', label: 'Page number in its chapter' },
  { token: 'pageNo', label: 'Page number in the comic' },
  { token: 'title', label: 'Page title' },
  { token: 'date', label: 'Export date' },
] as const;

export type NameToken = (typeof NAME_TOKENS)[number]['token'];

export interface NameContext {
  project: string;
  chapter: string;
  chapterNo: number;
  page: number;
  pageNo: number;
  title: string;
  /** YYYY-MM-DD. */
  date: string;
}

/** How many digits each number gets when zero-padding (0: no padding). */
export interface NamePadding {
  chapterNo: number;
  page: number;
  pageNo: number;
}

const NO_PADDING: NamePadding = { chapterNo: 0, page: 0, pageNo: 0 };

/** Fills in a template's tokens. Unknown tokens are left as they are. */
export function expandName(template: string, ctx: NameContext, pad: NamePadding = NO_PADDING): string {
  return template.replace(/\{(\w+)\}/g, (whole, token: string) => {
    switch (token) {
      case 'chapterNo':
      case 'page':
      case 'pageNo':
        return String(ctx[token]).padStart(pad[token], '0');
      case 'project':
      case 'chapter':
      case 'title':
      case 'date':
        return ctx[token];
      default:
        return whole;
    }
  });
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/**
 * A name every file system accepts: no path separators, reserved or control
 * characters, no trailing dots or spaces, not a reserved Windows name, and
 * at most 120 characters. Empty names become `fallback`.
 */
export function safeFileName(name: string, fallback = 'page'): string {
  let s = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (s.length > 120) s = s.slice(0, 120).trim();
  if (!s || /^\.+$/.test(s)) s = fallback;
  if (RESERVED.test(s)) s = `${s}_`;
  return s;
}

/** Keeps names unique (case-insensitively) by adding " (2)", " (3)"…; `taken` is updated. */
export function uniqueName(base: string, extension: string, taken: Set<string>): string {
  let name = `${base}.${extension}`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n}).${extension}`;
  taken.add(name.toLowerCase());
  return name;
}

/** YYYY-MM-DD in local time. */
export function dateStamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
