import { describe, expect, it } from 'vitest';
import { fuzzyMatch, fuzzyRank, parsePageQuery } from '@core/search';

describe('fuzzyMatch', () => {
  it('matches subsequences, ignoring case and accents', () => {
    expect(fuzzyMatch('fp', 'Fit page')).not.toBeNull();
    expect(fuzzyMatch('PAGINA', 'Página siguiente')).not.toBeNull();
    expect(fuzzyMatch('xyz', 'Fit page')).toBeNull();
  });

  it('needs every token, in any order', () => {
    expect(fuzzyMatch('page fit', 'Fit page')).not.toBeNull();
    expect(fuzzyMatch('page zoom', 'Fit page')).toBeNull();
  });

  it('returns the matched positions', () => {
    expect(fuzzyMatch('fit', 'Fit page')?.indices).toEqual([0, 1, 2]);
    expect(fuzzyMatch('fp', 'Fit page')?.indices).toEqual([0, 4]);
  });

  it('prefers word starts, prefixes and shorter texts', () => {
    const ranked = fuzzyRank(['Show grid', 'Gridlock', 'Toggle snapping to grid'], 'grid', (s) => s);
    expect(ranked.map((r) => r.item)).toEqual(['Gridlock', 'Show grid', 'Toggle snapping to grid']);
    const word = fuzzyRank(['Undo', 'Group'], 'gr', (s) => s);
    expect(word[0]!.item).toBe('Group');
    expect(fuzzyRank(['Rename page', 'Remove page'], 'rp', (s) => s).length).toBe(2);
  });

  it('applies a boost, for recent items', () => {
    const ranked = fuzzyRank(
      ['Fit page', 'Fit width'],
      'fit',
      (s) => s,
      (s) => (s === 'Fit width' ? 50 : 0),
    );
    expect(ranked[0]!.item).toBe('Fit width');
  });

  it('keeps everything for an empty query', () => {
    expect(fuzzyRank(['a', 'b'], '  ', (s) => s).map((r) => r.item)).toEqual(['a', 'b']);
  });
});

describe('parsePageQuery', () => {
  it('reads page numbers', () => {
    expect(parsePageQuery('12')).toBe(12);
    expect(parsePageQuery('p12')).toBe(12);
    expect(parsePageQuery('page 12')).toBe(12);
    expect(parsePageQuery('Go to page 3')).toBe(3);
    expect(parsePageQuery('#7')).toBe(7);
    expect(parsePageQuery('0')).toBeNull();
    expect(parsePageQuery('page twelve')).toBeNull();
    expect(parsePageQuery('fit page')).toBeNull();
  });
});
