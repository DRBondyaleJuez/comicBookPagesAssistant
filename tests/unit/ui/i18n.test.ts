import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptMessages } from '../../../tools/i18n/messages.mjs';
import { labels, markup } from '../../../src/ui/i18n/es';
import { Matcher, fill } from '../../../src/ui/i18n/match';

const catalog: Record<string, string> = { ...labels, ...markup };
const placeholders = (s: string) => new Set(s.match(/\{\d\}/g) ?? []);

/** Text found by the scanner that stays in English, matched against "text (file property)". */
const ENGLISH_ON_PURPOSE: RegExp[] = [
  // Errors for agents and developers, never caused by the interface.
  /^(Chapter|Page|Panel|Element|Divider|Node|Asset|Balloon|Group|Guide|Template|Text style|Font|Shape|Image|Effect|Linked balloon|Target|Version)s? .*\{0\}/,
  /\{0\}.* (does not exist|is not|not found|no longer|has no|already)/,
  /^(No guide at index|Give one pair of handles|Built-in template ids|An uploaded font needs|Unknown command|invalid payload|Not a document format)/,
  /^(Duplicate chapter|Edge \{0\}|Asset key)/,
  // Not text: canvas node names, database modes, reasons used as keys, halves of a plural.
  /\(src\/canvas\/\S+ name\)$/,
  /db\.transaction\)$/,
  /\(src\/ui\/stores\/assets\.svelte\.ts reason\)$/,
  /^(was|s were) /,
  // Names given to the user's own things, and font families.
  /^\{0\} \((edited|copy)\)/,
  /\(src\/core\/text\/fonts\.ts label\)$/,
  // Notes about old file versions.
  /\(src\/core\/model\/migrations\.ts /,
];

describe('Spanish catalog', () => {
  it('only uses placeholders the English message has', () => {
    for (const [en, es] of Object.entries(catalog)) {
      const known = placeholders(en);
      for (const p of placeholders(es)) expect(known, `${en} → ${es}`).toContain(p);
    }
  });

  it('has no empty translations', () => {
    for (const [en, es] of Object.entries(catalog)) expect(es.trim(), en).not.toBe('');
  });

  it('covers the labels, messages and errors written in scripts', () => {
    const matcher = new Matcher(catalog);
    const missing = [...scriptMessages()]
      .filter(([text]) => !(text in catalog) && matcher.translate(text) === text)
      .map(([text, where]) => `${text} (${where})`)
      .filter((found) => !ENGLISH_ON_PURPOSE.some((r) => r.test(found)));
    expect(missing).toEqual([]);
  });

  it('is complete for static text in markup', () => {
    // Text between tags must go through tr(): look for words left in plain markup.
    const walk = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
      );
    const left: string[] = [];
    for (const file of walk('src/ui').filter(
      (f) => f.endsWith('.svelte') && !/[\\/](dev|perf)[\\/]/.test(f),
    )) {
      const html = readFileSync(file, 'utf8')
        .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(code|kbd|Kbd)\b[\s\S]*?<\/\1>/g, '');
      for (const m of html.matchAll(/\s(?:aria-label|title|placeholder|label)="([^"{]*[a-z]{3}[^"{]*)"/g))
        left.push(`${file}: ${m[1]}`);
    }
    expect(left).toEqual([]);
  });
});

describe('Matcher', () => {
  const m = new Matcher({
    'Delete page': 'Eliminar página',
    'Delete {0} pages': 'Eliminar {0} páginas',
    'Delete {0}': 'Eliminar {0}',
    'Applied “{0}”': 'Se aplicó «{0}»',
    Grid: 'Cuadrícula',
    '{0} of {1}': '{0} de {1}',
    'Swap {0} with {1}': 'Poner {1} por {0}',
  });

  it('prefers exact messages, then the most specific pattern', () => {
    expect(m.translate('Delete page')).toBe('Eliminar página');
    expect(m.translate('Delete 3 pages')).toBe('Eliminar 3 páginas');
    expect(m.translate('Delete Cover')).toBe('Eliminar Cover');
  });

  it('translates known arguments and can reorder them', () => {
    expect(m.translate('Applied “Grid”')).toBe('Se aplicó «Cuadrícula»');
    expect(m.translate('Swap A with B')).toBe('Poner B por A');
  });

  it('leaves unknown text and prototype names alone', () => {
    expect(m.translate('The Midnight Courier')).toBe('The Midnight Courier');
    expect(m.translate('3 of 4')).toBe('3 of 4');
    expect(m.translate('constructor')).toBe('constructor');
  });
});

describe('fill', () => {
  it('fills placeholders in any order', () => {
    expect(fill('{1} · {0}', ['a', 2])).toBe('2 · a');
    expect(fill('plain', [])).toBe('plain');
  });
});
