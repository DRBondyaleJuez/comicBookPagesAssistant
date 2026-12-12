import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { METHODS, apiDocs, createApi, type Api } from '@core/api';
import { DocumentStore } from '@core/commands';
import { createProject, orderedPageIds } from '@core/model';
import { CONSOLE_EXAMPLES } from '../../../../src/ui/console/examples';
import { Repl, show } from '../../../../src/ui/console/repl';
import { labels, markup } from '../../../../src/ui/i18n/es';

function makeApi(): Api {
  const store = new DocumentStore(createProject({ name: 'Docs', pagesPerChapter: 1 }));
  return createApi({
    source: 'api',
    store: () => store,
    selection: () => ({
      pageId: orderedPageIds(store.project)[0]!,
      panelIds: [],
      dividerIds: [],
      elementIds: [],
    }),
    storeImage: () =>
      Promise.resolve({
        hash: 'c'.repeat(64),
        name: 'pixel',
        mime: 'image/png',
        bytes: 70,
        width: 1,
        height: 1,
        hasAlpha: false,
      }),
    renderPage: () => Promise.resolve({ dataUrl: 'data:,', mime: 'image/png', width: 1, height: 1 }),
  });
}

describe('docs/agent', () => {
  it('is up to date (run `npm run docs:api`)', () => {
    for (const [name, text] of Object.entries(apiDocs())) {
      expect(readFileSync(`docs/agent/${name}`, 'utf8').replace(/\r\n/g, '\n') === text, name).toBe(true);
    }
  });

  const readme = readFileSync('docs/agent/README.md', 'utf8').replace(/\r\n/g, '\n');
  const blocks = [...readme.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]!);
  it.each(blocks.map((code, i) => [i + 1, code]))('guide example %i works', async (_i, code) => {
    await new Repl(makeApi(), () => {}).run(code);
  });
  it.each(CONSOLE_EXAMPLES.map((e) => [e.id, e.code]))('console example "%s" works', async (_id, code) => {
    expect(await new Repl(makeApi(), () => {}).run(code)).toBeDefined();
  });

  it('has Spanish names for its undo steps', () => {
    const missing = Object.values(METHODS).flatMap((m) =>
      m.kind === 'action' && typeof m.label === 'string' && !(m.label in labels || m.label in markup)
        ? [m.label]
        : [],
    );
    expect(missing).toEqual([]);
  });
});

describe('console', () => {
  const run = (code: string, repl = new Repl({}, () => {})) => repl.run(code);

  it('returns the last expression, awaited', async () => {
    expect(await run('1 + 1')).toBe(2);
    expect(await run('{ a: 1 }')).toEqual({ a: 1 });
    expect(await run('const a = 2\nconst b = await Promise.resolve(3)\na * b')).toBe(6);
    expect(await run('for (let i = 0; i < 3; i++) {}\n')).toBeUndefined();
    expect(await run('[1, 2, 3]\n  .map((n) => n * 2)\n  .join("-")')).toBe('2-4-6');
  });

  it('keeps variables and the last result between runs', async () => {
    const repl = new Repl({}, () => {});
    await run('let x = 5', repl);
    expect(await run('x + 1', repl)).toBe(6);
    expect(await run('_ * 2', repl)).toBe(12);
    await run('y = 9', repl);
    expect('y' in globalThis).toBe(false);
  });

  it('reports mistakes', async () => {
    await expect(run('const = 3')).rejects.toThrow(SyntaxError);
    await expect(run('missing + 1')).rejects.toThrow('missing is not defined');
  });

  it('passes on console.log', async () => {
    const lines: unknown[][] = [];
    await new Repl({}, (v) => lines.push(v)).run('console.log("a", 1)');
    expect(lines).toEqual([['a', 1]]);
  });

  it('prints values compactly', () => {
    expect(show({ at: { x: 1, y: -2.5 } })).toBe('{\n  "at": { "x": 1, "y": -2.5 }\n}');
    expect(show(undefined)).toBe('undefined');
    expect(show('x'.repeat(20_000)).length).toBeLessThan(12_010);
    expect(show({ url: `data:image/png;base64,${'A'.repeat(5000)}` }).length).toBeLessThan(200);
  });
});
