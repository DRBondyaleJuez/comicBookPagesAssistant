import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PT_TO_MM,
  fitText,
  guessFontFace,
  fontMime,
  layoutBoxText,
  layoutText,
  nearestWeight,
  BUNDLED_FONTS,
  FONT_GROUPS,
  matchesFont,
  projectFontFamilies,
  shrinkScale,
  type TextMeasurer,
} from '@core/text';
import { DEFAULT_TEXT_STYLE, cloneTextStyle, newId, type TextStyle } from '@core/model';

/** Every character is exactly half an em wide: easy numbers. */
const mono: TextMeasurer = (text, font) => [...text].length * font.size * 0.5;

function style(patch: Partial<TextStyle> = {}): TextStyle {
  // 1 em = 10 mm, line height 1.
  return {
    ...cloneTextStyle(DEFAULT_TEXT_STYLE),
    fontSize: 10 / PT_TO_MM,
    lineHeight: 1,
    allCaps: false,
    ...patch,
  };
}

describe('layoutText (horizontal)', () => {
  it('wraps words at the box width', () => {
    // "aaaa" = 20 mm, space = 5 mm: two words fit in 45 mm, not three.
    const l = layoutText('aaaa bbbb cccc', style({ align: 'left' }), {
      box: { width: 45, height: 100 },
      wrap: true,
      measure: mono,
    });
    expect(l.lines).toBe(2);
    expect(l.runs.map((r) => [r.text, r.x])).toEqual([
      ['aaaa', 0],
      ['bbbb', 25],
      ['cccc', 0],
    ]);
    expect(l.height).toBe(20);
  });

  it('keeps one line per paragraph without wrapping and reports the natural width', () => {
    const l = layoutText('ab cd\nlonger line', style(), {
      box: { width: 1, height: 1 },
      wrap: false,
      measure: mono,
    });
    expect(l.lines).toBe(2);
    expect(l.width).toBe(55); // "longer line" = 11 chars
    expect(l.overflow).toBe(true);
  });

  it('aligns lines and centers the block vertically', () => {
    const box = { width: 50, height: 30 };
    const center = layoutText('ab', style({ align: 'center' }), { box, wrap: true, measure: mono });
    expect(center.runs[0]).toMatchObject({ x: 20, y: 15 });
    const right = layoutText('ab', style({ align: 'right', verticalAlign: 'top' }), {
      box,
      wrap: true,
      measure: mono,
    });
    expect(right.runs[0]).toMatchObject({ x: 40, y: 5 });
    const bottom = layoutText('ab', style({ verticalAlign: 'bottom' }), { box, wrap: true, measure: mono });
    expect(bottom.runs[0]!.y).toBe(25);
  });

  it('justifies every line but the last of a paragraph', () => {
    const l = layoutText('aa bb cc dd', style({ align: 'justify', verticalAlign: 'top' }), {
      box: { width: 40, height: 100 },
      wrap: true,
      measure: mono,
    });
    // Line 1: "aa bb cc" (40 mm exactly) then "dd" alone, left aligned.
    const line1 = l.runs.filter((r) => r.y === 5);
    expect(line1.map((r) => r.x)).toEqual([0, 15, 30]);
    expect(l.runs.at(-1)).toMatchObject({ text: 'dd', x: 0 });
  });

  it('spaces letters out and records where each one goes', () => {
    const l = layoutText('abc', style({ letterSpacing: 0.1, align: 'left' }), {
      box: { width: 100, height: 20 },
      wrap: true,
      measure: mono,
    });
    expect(l.runs[0]!.chars).toEqual([0, 6, 12]);
  });

  it('splits a word longer than the box', () => {
    const l = layoutText('abcdefgh', style({ align: 'left' }), {
      box: { width: 20, height: 100 },
      wrap: true,
      measure: mono,
    });
    expect(l.broken).toBe(true);
    expect(l.runs.map((r) => r.text)).toEqual(['abcd', 'efgh']);
  });

  it('shows all caps without changing the text', () => {
    const l = layoutText('Hi there', style({ allCaps: true }), {
      box: { width: 100, height: 20 },
      wrap: true,
      measure: mono,
    });
    expect(l.runs.map((r) => r.text)).toEqual(['HI', 'THERE']);
  });
});

describe('layoutText (vertical)', () => {
  it('stacks characters in columns that run right to left', () => {
    const l = layoutText(
      'abc\nde',
      style({ orientation: 'vertical', align: 'right', verticalAlign: 'top' }),
      {
        box: { width: 40, height: 100 },
        wrap: true,
        measure: mono,
      },
    );
    expect(l.vertical).toBe(true);
    expect(l.lines).toBe(2);
    // First column on the right edge of the box.
    expect(l.runs.filter((r) => r.x === 35).map((r) => r.text)).toEqual(['a', 'b', 'c']);
    expect(l.runs.filter((r) => r.x === 25).map((r) => r.text)).toEqual(['d', 'e']);
    expect(l.runs[0]!.y).toBe(5);
  });

  it('wraps a column at the box height', () => {
    const l = layoutText('abcdef', style({ orientation: 'vertical' }), {
      box: { width: 40, height: 30 },
      wrap: true,
      measure: mono,
    });
    expect(l.lines).toBe(2);
  });
});

describe('fitText', () => {
  const s = style({ align: 'left' });
  it('sizes auto-width boxes to the text', () => {
    expect(fitText('abcd', s, { width: 5, height: 5 }, 'autoWidth', mono)).toMatchObject({
      height: 10,
      scale: 1,
    });
    expect(fitText('abcd', s, { width: 5, height: 5 }, 'autoWidth', mono).width).toBeCloseTo(20, 2);
  });

  it('grows the height of fixed-width boxes', () => {
    expect(fitText('aaaa bbbb cccc', s, { width: 45, height: 5 }, 'growBox', mono)).toEqual({
      width: 45,
      height: 20,
      scale: 1,
    });
  });

  it('keeps an empty text big enough to click', () => {
    const fit = fitText('', s, { width: 50, height: 50 }, 'autoWidth', mono);
    expect(fit.width).toBeGreaterThan(0);
    expect(fit.height).toBe(10);
  });

  it('shrinks text until it fits without splitting words', () => {
    const box = { width: 40, height: 10 };
    expect(shrinkScale('ab', s, box, mono)).toBe(1);
    const scale = shrinkScale('aaaa bbbb cccc', s, box, mono);
    expect(scale).toBeLessThan(1);
    const l = layoutBoxText('aaaa bbbb cccc', s, box, 'shrinkText', mono);
    expect(l.overflow).toBe(false);
    expect(l.broken).toBe(false);
    expect(l.scale).toBeCloseTo(scale, 6);
  });
});

describe('fonts', () => {
  it('lists bundled fonts by group, each with its styles, outlines and package', () => {
    const order = FONT_GROUPS.map((g) => g.id);
    const at = BUNDLED_FONTS.map((f) => order.indexOf(f.group!));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    const css = readFileSync('src/ui/theme/base.css', 'utf8');
    const outlines = readFileSync('src/services/fonts/outlines.ts', 'utf8');
    for (const f of BUNDLED_FONTS) {
      if (f.family === 'Inter Variable') continue; // The interface font: loaded in main.ts, without outlines.
      const slug = f.family.toLowerCase().replace(/ /g, '-');
      for (const w of f.weights) {
        expect(css).toContain(`@fontsource/${slug}/${w}.css`);
        expect(outlines).toContain(`@fontsource/${slug}/files/${slug}-latin-${w}-normal.woff?url`);
        expect(readFileSync(`node_modules/@fontsource/${slug}/${w}.css`, 'utf8')).toContain(
          `font-family: '${f.family}'`,
        );
      }
    }
  });

  it('finds fonts by name, group or use, also in the language of the interface', () => {
    const find = (q: string, tr?: (t: string) => string) =>
      BUNDLED_FONTS.filter((f) => matchesFont(f, q, tr)).map((f) => f.family);
    expect(find('')).toHaveLength(BUNDLED_FONTS.length);
    expect(find(' lacq')).toEqual(['Lacquer']);
    expect(find('horror').length).toBeGreaterThan(20);
    expect(find('blood')).toEqual(['Nosifer', 'Rubik Wet Paint']);
    expect(find('terror', (t) => (t === 'Horror' ? 'Terror' : t))).toEqual(find('horror'));
  });

  it('lists bundled fonts then uploaded families with their weights', () => {
    const families = projectFontFamilies({
      fonts: [
        { id: newId('font'), family: 'Inkwell', source: 'user', hash: 'a'.repeat(64), weight: 700 },
        {
          id: newId('font'),
          family: 'Inkwell',
          source: 'user',
          hash: 'b'.repeat(64),
          weight: 400,
          italic: true,
        },
      ],
    });
    expect(families[0]!.family).toBe('Comic Neue');
    expect(families.at(-1)).toMatchObject({
      family: 'Inkwell',
      weights: [400, 700],
      italic: true,
      source: 'user',
    });
  });

  it('picks the nearest available weight', () => {
    expect(nearestWeight([400], 700)).toBe(400);
    expect(nearestWeight([300, 400, 700], 600)).toBe(700);
  });

  it('guesses family, weight and style from file names', () => {
    expect(guessFontFace('Blambot-BoldItalic.otf')).toEqual({ family: 'Blambot', weight: 700, italic: true });
    expect(guessFontFace('MyComicFont.ttf')).toEqual({ family: 'My Comic Font', weight: 400, italic: false });
    expect(guessFontFace('ink_light.woff2')).toEqual({ family: 'ink', weight: 300, italic: false });
    expect(fontMime('a.WOFF2')).toBe('font/woff2');
    expect(fontMime('a.png')).toBeNull();
  });
});
