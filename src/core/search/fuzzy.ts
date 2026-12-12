/** Fuzzy matching for the command palette and other quick pickers. */

export interface FuzzyMatch {
  /** Higher is better. */
  score: number;
  /** Positions of the matched characters in the text, ascending. */
  indices: number[];
}

/** Combining accents (U+0300 to U+036F), stripped after NFD so "página" matches "pagina". */
const ACCENTS = new RegExp('[\\u0300-\\u036f]', 'g');
const fold = (s: string) => s.normalize('NFD').replace(ACCENTS, '').toLowerCase();

function isWordStart(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text[i - 1]!;
  const cur = text[i]!;
  return (
    /[\s\-_/.:·(]/.test(prev) ||
    (/[a-z]/.test(prev) && /[A-Z]/.test(cur)) ||
    (/\D/.test(prev) && /\d/.test(cur))
  );
}

/**
 * Matches one token as a subsequence of the text. Prefers matches at word
 * starts and consecutive runs; returns null when not every character is found.
 */
function matchToken(token: string, text: string, folded: string): FuzzyMatch | null {
  if (!token) return { score: 0, indices: [] };
  // A plain substring at a word start beats any scattered match.
  let best: FuzzyMatch | null = null;
  let from = folded.indexOf(token);
  while (from !== -1) {
    const indices = Array.from({ length: token.length }, (_, k) => from + k);
    const score = token.length * 10 + (isWordStart(text, from) ? 30 : 8) + (from === 0 ? 20 : 0);
    if (!best || score > best.score) best = { score, indices };
    from = folded.indexOf(token, from + 1);
  }
  if (best) return best;

  // Scattered: greedy from the left, jumping to word starts when that keeps the match possible.
  const indices: number[] = [];
  let score = 0;
  let pos = 0;
  let prev = -2;
  for (const ch of token) {
    let at = -1;
    for (let i = pos; i < folded.length; i++) {
      if (folded[i] !== ch) continue;
      if (at === -1) at = i;
      if (i === prev + 1) {
        at = i;
        break;
      }
      if (isWordStart(text, i)) {
        at = i;
        break;
      }
    }
    if (at === -1) return null;
    score += 1;
    if (at === prev + 1) score += 6;
    if (isWordStart(text, at)) score += 8;
    score -= Math.min(4, at - pos) * 0.5;
    indices.push(at);
    prev = at;
    pos = at + 1;
  }
  return { score, indices };
}

/**
 * Scores `text` against a query of space-separated tokens (any order, all
 * required). Case and accents are ignored. Null when a token does not match.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const tokens = fold(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return { score: 0, indices: [] };
  const folded = fold(text);
  // Folding can change length (rare ligatures); fall back to the folded text for word starts.
  const shape = folded.length === text.length ? text : folded;
  let score = 0;
  const all = new Set<number>();
  for (const t of tokens) {
    const m = matchToken(t, shape, folded);
    if (!m) return null;
    score += m.score;
    for (const i of m.indices) all.add(i);
  }
  // Shorter texts win ties: "Fit page" over "Fit page width options".
  score -= text.length * 0.05;
  return { score, indices: [...all].sort((a, b) => a - b) };
}

/** Items that match the query, best first; keeps input order on equal scores. */
export function fuzzyRank<T>(
  items: readonly T[],
  query: string,
  text: (item: T) => string,
  boost: (item: T) => number = () => 0,
): { item: T; match: FuzzyMatch }[] {
  const out: { item: T; match: FuzzyMatch; i: number }[] = [];
  items.forEach((item, i) => {
    const match = fuzzyMatch(query, text(item));
    if (match) out.push({ item, match: { ...match, score: match.score + boost(item) }, i });
  });
  out.sort((a, b) => b.match.score - a.match.score || a.i - b.i);
  return out.map(({ item, match }) => ({ item, match }));
}

/** "12", "p12", "page 12", "go to page 12", "#12" → 12; anything else → null. */
export function parsePageQuery(query: string): number | null {
  const m = /^\s*(?:go\s*to\s+)?(?:(?:page|pg|p)\.?\s*)?#?\s*(\d{1,5})\s*$/i.exec(query);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? n : null;
}
