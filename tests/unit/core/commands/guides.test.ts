import { describe, expect, it } from 'vitest';
import { DocumentStore, addGuide, clearGuides, moveGuide, removeGuide } from '@core/commands';
import { ProjectSchema, createProject, orderedPageIds } from '@core/model';

describe('guide commands', () => {
  it('adds, moves and removes page and project guides', () => {
    const project = createProject({ name: 'Guides' });
    const store = new DocumentStore(project);
    const pageId = orderedPageIds(project)[0]!;

    const { index } = store.run(addGuide, { scope: 'page', pageId, axis: 'vertical', position: 50 });
    store.run(addGuide, { scope: 'project', axis: 'horizontal', position: 20 });
    expect(store.project.pages[pageId]?.guides.vertical).toEqual([50]);
    expect(store.project.guides.horizontal).toEqual([20]);

    store.run(moveGuide, { scope: 'page', pageId, axis: 'vertical', index, position: 60 });
    expect(store.project.pages[pageId]?.guides.vertical).toEqual([60]);
    store.run(removeGuide, { scope: 'project', axis: 'horizontal', index: 0 });
    expect(store.project.guides.horizontal).toEqual([]);
    expect(ProjectSchema.safeParse(store.project).success).toBe(true);

    store.run(clearGuides, { scope: 'page', pageId });
    expect(store.project.pages[pageId]?.guides.vertical).toEqual([]);
    store.undo();
    expect(store.project.pages[pageId]?.guides.vertical).toEqual([60]);
  });

  it('rejects bad indexes and page guides without a page', () => {
    const store = new DocumentStore(createProject({ name: 'Bad' }));
    expect(() => store.run(removeGuide, { scope: 'project', axis: 'vertical', index: 0 })).toThrow(
      /No guide/,
    );
    expect(() => store.run(addGuide, { scope: 'page', axis: 'vertical', position: 1 })).toThrow(/pageId/);
  });
});
