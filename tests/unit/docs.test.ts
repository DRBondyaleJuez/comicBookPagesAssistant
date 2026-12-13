import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SHORTCUTS, FIXED_SHORTCUTS, formatChord } from '@core/keymap';

const PAGES = [
  'README.md',
  'docs/user-guide.md',
  'docs/agent/README.md',
  'docs/perf.md',
  'docs/releasing.md',
  'tools/cli/README.md',
  'tools/mcp-server/README.md',
];
const read = (file: string) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const withoutCode = (text: string) => text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');

/** A shortcut as the guide writes it. */
function keyText(chord: string) {
  const text = chord === 'Mod' ? 'Ctrl' : formatChord(chord);
  return text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``;
}

/** The ids GitHub gives a page's headings. */
const anchors = (text: string) =>
  [...withoutCode(text).matchAll(/^#+ (.+)$/gm)].map(([, title]) =>
    title!
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-'),
  );

describe('documentation', () => {
  it.each(PAGES)('%s links to files and headings that exist', (page) => {
    for (const [, target] of withoutCode(read(page)).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(target!)) continue;
      const [file, anchor] = target!.split('#');
      const path = file ? join(dirname(page), file) : page;
      expect(existsSync(path), target).toBe(true);
      if (anchor) expect(anchors(read(path)), target).toContain(anchor);
    }
  });

  it('shows every picture in docs/images', () => {
    const text = PAGES.map(read).join('\n');
    for (const file of readdirSync('docs/images')) expect(text, file).toContain(`images/${file}`);
  });

  it('lists every keyboard shortcut', () => {
    const guide = read('docs/user-guide.md').replace(/ +/g, ' ');
    for (const { label, keys } of [...DEFAULT_SHORTCUTS, ...FIXED_SHORTCUTS]) {
      const text = keys.map(keyText).join(', ');
      expect(guide).toContain(`| ${label} | ${text} |`);
    }
  });
});
