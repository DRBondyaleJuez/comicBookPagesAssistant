import { describe, expect, it } from 'vitest';
import { createSampleComic } from '@core/sample';
import { ProjectSchema, checkIntegrity, flattenElements, orderedPageIds } from '@core/model';

describe('createSampleComic', () => {
  const project = createSampleComic();

  it('is a valid project with two chapters and six titled pages', () => {
    expect(() => ProjectSchema.parse(project)).not.toThrow();
    expect(checkIntegrity(project)).toEqual([]);
    expect(project.chapters.map((c) => c.pageIds.length)).toEqual([3, 3]);
    const pages = orderedPageIds(project).map((id) => project.pages[id]!);
    expect(pages.every((p) => p.title)).toBe(true);
    expect(project.chapters.every((c) => c.synopsis)).toBe(true);
  });

  it('shows off layouts, balloons, SFX and shapes', () => {
    const pages = orderedPageIds(project).map((id) => project.pages[id]!);
    expect(pages.filter((p) => p.layout.panels.length > 1).length).toBeGreaterThanOrEqual(4);
    const elements = pages.flatMap((p) => flattenElements(p.elements));
    const kinds = new Set(elements.map((e) => (e.type === 'balloon' ? `balloon:${e.kind}` : e.type)));
    for (const k of [
      'sfx',
      'shape',
      'text',
      'balloon:speech',
      'balloon:thought',
      'balloon:shout',
      'balloon:electronic',
      'balloon:caption',
    ])
      expect(kinds).toContain(k);
    expect(elements.some((e) => e.type === 'sfx' && e.fontFamily === 'Creepster')).toBe(true);
  });

  it('gets a new id each time', () => {
    expect(createSampleComic().id).not.toBe(project.id);
  });
});
