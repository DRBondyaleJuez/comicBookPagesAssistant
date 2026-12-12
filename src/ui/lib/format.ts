import { localizeDecimals, locale, tr } from '@ui/i18n';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${localizeDecimals((bytes / 1024).toFixed(1))} KB`;
  if (bytes < 1024 ** 3) return `${localizeDecimals((bytes / 1024 ** 2).toFixed(1))} MB`;
  return `${localizeDecimals((bytes / 1024 ** 3).toFixed(2))} GB`;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "5 minutes ago", "yesterday", "just now". */
export function formatRelativeTime(iso: string, now = Date.now()): string {
  const seconds = (Date.parse(iso) - now) / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) {
      const rtf = new Intl.RelativeTimeFormat(locale.tag, { numeric: 'auto' });
      return rtf.format(Math.round(seconds / size), unit);
    }
  }
  return tr('just now');
}

export const pagesText = (n: number) => (n === 1 ? tr('1 page') : tr('{0} pages', n));
export const chaptersText = (n: number) => (n === 1 ? tr('1 chapter') : tr('{0} chapters', n));
export const wordsText = (n: number) => (n === 1 ? tr('1 word') : tr('{0} words', n));
