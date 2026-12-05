import { describe, expect, it } from 'vitest';
import { formatBytes, formatRelativeTime } from '../../../src/ui/lib/format';
import { parseHash, routeHash } from '../../../src/ui/lib/routes';

describe('routes', () => {
  it('parses and builds hashes', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#/')).toEqual({ name: 'home' });
    expect(parseHash('#/project/prj_abc')).toEqual({ name: 'project', id: 'prj_abc' });
    expect(routeHash({ name: 'project', id: 'prj_a b' })).toBe('#/project/prj_a%20b');
    expect(parseHash(routeHash({ name: 'project', id: 'prj_a b' }))).toEqual({
      name: 'project',
      id: 'prj_a b',
    });
  });
});

describe('format', () => {
  it('formats bytes', () => {
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 ** 2)).toBe('5.0 MB');
  });

  it('formats relative times', () => {
    const now = Date.parse('2026-01-10T12:00:00Z');
    expect(formatRelativeTime('2026-01-10T11:59:50Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-01-10T11:55:00Z', now)).toMatch(/5 minutes ago/);
    expect(formatRelativeTime('2026-01-09T12:00:00Z', now)).toMatch(/yesterday|1 day ago/);
  });
});
