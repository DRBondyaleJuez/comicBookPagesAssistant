/** Find and replace across the words of a project: balloons, text and SFX. */
import { flattenElements, orderedPageIds, type ElementId, type PageId, type Project } from '../model';

export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
  /** Treat the query as a regular expression. */
  regex: boolean;
}

export interface TextMatch {
  pageId: PageId;
  elementId: ElementId;
  elementType: 'balloon' | 'text' | 'sfx';
  /** Character offsets in the element's text. */
  start: number;
  end: number;
  /** Some text around the match, for the results list (with … where it is cut). */
  before: string;
  match: string;
  after: string;
}

export class FindError extends Error {}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The search as a global regular expression; throws FindError for an invalid pattern. */
export function findPattern(query: string, options: FindOptions): RegExp {
  let source = options.regex ? query : escape(query);
  if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  try {
    return new RegExp(source, `gu${options.matchCase ? '' : 'i'}`);
  } catch (err) {
    throw new FindError(err instanceof Error ? err.message : 'Invalid pattern');
  }
}

/** Matches in one text (empty matches are skipped). */
export function matchesIn(text: string, pattern: RegExp): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  pattern.lastIndex = 0;
  for (const m of text.matchAll(pattern)) {
    if (m[0].length) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

const CONTEXT = 24;

/** Every match in the project, page by page in reading order. */
export function findInProject(project: Project, query: string, options: FindOptions): TextMatch[] {
  if (!query) return [];
  const pattern = findPattern(query, options);
  const out: TextMatch[] = [];
  for (const pageId of orderedPageIds(project)) {
    const page = project.pages[pageId];
    if (!page) continue;
    for (const e of flattenElements(page.elements)) {
      if (e.type !== 'balloon' && e.type !== 'text' && e.type !== 'sfx') continue;
      for (const { start, end } of matchesIn(e.text, pattern)) {
        out.push({
          pageId,
          elementId: e.id,
          elementType: e.type,
          start,
          end,
          before:
            (start > CONTEXT ? '…' : '') +
            e.text.slice(Math.max(0, start - CONTEXT), start).replace(/\s+/g, ' '),
          match: e.text.slice(start, end),
          after:
            e.text.slice(end, end + CONTEXT).replace(/\s+/g, ' ') +
            (end + CONTEXT < e.text.length ? '…' : ''),
        });
      }
    }
  }
  return out;
}

/**
 * The text with every match replaced. With a regular expression, $1, $2 … and
 * $& in the replacement insert captured text.
 */
export function replaceIn(text: string, query: string, replacement: string, options: FindOptions): string {
  const pattern = findPattern(query, options);
  return options.regex
    ? text.replace(pattern, (m, ...rest) => (m.length ? expand(replacement, m, rest) : m))
    : text.replace(pattern, (m) => (m.length ? replacement : m));
}

/** The replacement for one regular-expression match, with $& and $1..$9 expanded. */
export function expandReplacement(replacement: string, match: RegExpExecArray): string {
  return replacement.replace(/\$(&|\d)/g, (_, k: string) =>
    k === '&' ? match[0] : (match[Number(k)] ?? ''),
  );
}

/** Expands $& and $1..$9 in a replacement. */
function expand(replacement: string, match: string, rest: unknown[]): string {
  // The callback gets the groups, then the offset (a number), the text and named groups.
  const groups = rest.slice(
    0,
    rest.findIndex((g) => typeof g === 'number'),
  ) as (string | undefined)[];
  return replacement.replace(/\$(&|\d)/g, (_, k: string) =>
    k === '&' ? match : (groups[Number(k) - 1] ?? ''),
  );
}
