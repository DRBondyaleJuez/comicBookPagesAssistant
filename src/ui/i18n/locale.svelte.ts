import type { labels, markup } from './es';
import { Matcher, fill, type Catalog } from './match';

export type Locale = 'en' | 'es';
/** Every message tr() knows: the English text itself. */
export type MessageKey = keyof typeof markup | keyof typeof labels;

/** Language names in their own language, for the switcher. */
export const LOCALES: readonly { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
];

const STORAGE_KEY = 'cbpm.locale';

function initialLocale(): Locale {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'en' || saved === 'es') return saved;
  return navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en';
}

/** The interface language. English is in the code; other catalogs load when they are needed. */
class LocaleState {
  current = $state<Locale>('en');
  private catalog = $state.raw<{ exact: Catalog; matcher: Matcher } | null>(null);

  /** Loads the saved (or the browser's) language; call before the first render. */
  async init(): Promise<void> {
    await this.load(initialLocale());
  }

  async set(locale: Locale): Promise<void> {
    localStorage.setItem(STORAGE_KEY, locale);
    await this.load(locale);
  }

  private async load(locale: Locale) {
    if (locale === 'es') {
      const es = await import('./es');
      const exact: Catalog = { ...es.labels, ...es.markup };
      this.catalog = { exact, matcher: new Matcher(exact) };
    } else this.catalog = null;
    this.current = locale;
    document.documentElement.lang = locale;
  }

  /** Tag for Intl: the browser's own variant of the language when it has one ("es-MX"). */
  get tag(): string {
    const own = globalThis.navigator?.languages?.find((l) => l.toLowerCase().startsWith(this.current));
    return own ?? this.current;
  }

  message(key: string): string {
    return this.catalog?.exact[key] ?? key;
  }

  match(text: string): string {
    const out = this.catalog ? this.catalog.matcher.translate(text) : text;
    // "Light||weight" tells apart English words with more than one translation.
    const i = out.indexOf('||');
    return i < 0 ? out : out.slice(0, i);
  }
}

export const locale = new LocaleState();

/** A message in the current language, with {0}, {1}… filled in. Reactive in templates and $derived. */
export function tr(key: MessageKey, ...args: unknown[]): string {
  return fill(locale.message(key), args);
}

/**
 * Translates text that arrives already built: labels from scripts and the
 * core, undo names, error messages. Text it does not know is returned as is.
 */
export function tx(text: string): string;
export function tx(text: string | undefined): string | undefined;
export function tx(text: string | undefined): string | undefined {
  return text === undefined ? undefined : locale.match(text);
}

const DECIMAL = /(\d)\.(\d)/g;

/** A number in the current language, with at most `digits` decimals and no grouping (for fields). */
export function formatNumber(value: number, digits = 2): string {
  return localizeDecimals(String(Number(value.toFixed(digits))));
}

/** Uses the language's decimal mark in text with numbers, such as "12.5 mm". */
export function localizeDecimals(text: string): string {
  return locale.current === 'es' ? text.replace(DECIMAL, '$1,$2') : text;
}

/** A date and time (ISO text or epoch milliseconds) in the current language. */
export function formatDate(
  value: string | number,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  return new Intl.DateTimeFormat(locale.tag, options).format(
    typeof value === 'string' ? Date.parse(value) : value,
  );
}
