/** Looking up messages in a catalog, without any UI state (so it can be unit tested). */

export type Catalog = Readonly<Record<string, string>>;

/** Replaces {0}, {1}… with the arguments. */
export function fill(message: string, args: readonly unknown[]): string {
  return args.length
    ? message.replace(/\{(\d)\}/g, (_, i: string) => String(args[Number(i)] ?? ''))
    : message;
}

interface Pattern {
  regex: RegExp;
  /** Argument index of each capture group. */
  order: number[];
  message: string;
  literal: number;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Translates finished English text, such as the undo label "Delete 3 pages":
 * an exact entry first, then entries with placeholders ("Delete {0} pages"),
 * the most specific first. Unknown text (names people typed) comes back as is.
 */
export class Matcher {
  private readonly patterns: Pattern[] = [];
  private readonly cache = new Map<string, string>();

  constructor(private readonly exact: Catalog) {
    for (const [key, message] of Object.entries(exact)) {
      if (!/\{\d\}/.test(key)) continue;
      const literal = key.replace(/\{\d\}/g, '').replace(/[^\p{L}]/gu, '').length;
      // Nearly all placeholder: it would match anything.
      if (literal < 4) continue;
      const order: number[] = [];
      const source = key
        .split(/(\{\d\})/)
        .map((part) => {
          if (!/^\{\d\}$/.test(part)) return escape(part);
          order.push(Number(part[1]));
          return '([\\s\\S]*?)';
        })
        .join('');
      this.patterns.push({ regex: new RegExp(`^${source}$`), order, message, literal });
    }
    this.patterns.sort((a, b) => b.literal - a.literal);
  }

  translate(text: string): string {
    const exact = this.lookup(text);
    if (exact !== undefined) return exact;
    const known = this.cache.get(text);
    if (known !== undefined) return known;
    let out = text;
    for (const p of this.patterns) {
      const m = p.regex.exec(text);
      if (!m) continue;
      const args: string[] = [];
      p.order.forEach((index, i) => (args[index] = this.lookup(m[i + 1]!) ?? m[i + 1]!));
      out = fill(p.message, args);
      break;
    }
    if (this.cache.size > 2000) this.cache.clear();
    this.cache.set(text, out);
    return out;
  }

  private lookup(text: string): string | undefined {
    return Object.hasOwn(this.exact, text) ? this.exact[text] : undefined;
  }
}
