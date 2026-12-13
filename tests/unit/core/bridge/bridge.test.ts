import { describe, expect, it } from 'vitest';
import {
  AppMessageSchema,
  makeCode,
  normalizeCode,
  pageChanges,
  parseMessage,
  prove,
  randomHex,
  sameProof,
} from '@core/bridge';
import { DocumentStore, setPageNotes } from '@core/commands';
import { createApi } from '@core/api';
import { createProject, type PageId } from '@core/model';

describe('pairing', () => {
  it('makes codes that are easy to read out and forgiving to type', () => {
    const codes = Array.from({ length: 200 }, makeCode);
    for (const code of codes) expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
    expect(new Set(codes).size).toBe(200);
    expect(normalizeCode(' k7qm 3xpd ')).toBe(normalizeCode('K7QM-3XPD'));
  });

  it('proves a secret for one connection and one side only', async () => {
    const [a, b] = [randomHex(), randomHex()];
    const proof = await prove('K7QM3XPD', 'server', a, b);
    expect(sameProof(proof, await prove('K7QM3XPD', 'server', a, b))).toBe(true);
    expect(sameProof(proof, await prove('K7QM3XPE', 'server', a, b))).toBe(false);
    expect(sameProof(proof, await prove('K7QM3XPD', 'app', a, b))).toBe(false);
    expect(sameProof(proof, await prove('K7QM3XPD', 'server', randomHex(), b))).toBe(false);
    expect(sameProof(proof, '')).toBe(false);
    expect(sameProof('', proof)).toBe(false);
    expect(sameProof(proof, proof.slice(0, 10))).toBe(false);
  });

  it('ignores anything that is not a message', () => {
    expect(parseMessage(AppMessageSchema, 'hello')).toBeNull();
    expect(parseMessage(AppMessageSchema, '{"type":"call"}')).toBeNull();
    expect(parseMessage(AppMessageSchema, '{"type":"refused"}')).toEqual({ type: 'refused' });
  });
});

describe('pageChanges', () => {
  it('lists the elements and panels a change touched', async () => {
    const store = new DocumentStore(createProject({ name: 'T', chapters: 1, pagesPerChapter: 2 }));
    const [pageId, other] = store.project.chapters[0]!.pageIds as [PageId, PageId];
    const api = createApi({ source: 'agent', store: () => store });
    const diff = async (work: () => unknown) => {
      const before = store.project;
      await work();
      return pageChanges(store.project, before);
    };

    const template = await diff(() => api.applyTemplate({ pageIds: [pageId], template: 'grid-2x2' }));
    expect(template).toHaveLength(1);
    expect(template[0]!.panelIds).toHaveLength(4);

    // Only the split panel and its new half change; the others keep their shape.
    const [first, second] = store.project.pages[pageId]!.layout.panels;
    const split = await diff(() => api.splitPanel({ panelId: first!.id, direction: 'horizontal' }));
    expect(split[0]!.panelIds).toHaveLength(2);
    expect(split[0]!.panelIds).toContain(first!.id);

    const balloon = await diff(() => api.addBalloon({ panelId: second!.id, text: 'Hi' }));
    expect(balloon).toMatchObject([{ pageId, panelIds: [] }]);
    expect(balloon[0]!.elementIds).toHaveLength(1);

    expect(await diff(() => store.run(setPageNotes, { pageId: other, notes: 'x' }))).toEqual([
      { pageId: other, elementIds: [], panelIds: [] },
    ]);
  });
});
