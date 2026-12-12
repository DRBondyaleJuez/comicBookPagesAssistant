import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createApi, type StoredImage } from '@core/api';
import { DocumentStore, type CommandSource } from '@core/commands';
import { boundingBox } from '@core/geometry/vec';
import { builtinTemplates, computePanels, panelReadingOrder, validateLayout } from '@core/layout';
import { createProject, liveArea, type Page, type PageId, type Project } from '@core/model';
import { PageSpecSchema, compilePageSpec, decompilePage, type PageSpec } from '@core/spec';

const stored = (source: string): Promise<StoredImage> =>
  Promise.resolve({
    hash: Buffer.from(source).toString('hex').padEnd(64, '0'),
    name: source,
    mime: 'image/png',
    bytes: 10,
    width: 100,
    height: 100,
    hasAlpha: false,
  });

function setup(rtl = false) {
  const project = createProject({ name: 'T', chapters: 1, pagesPerChapter: 1 });
  if (rtl) project.settings.readingDirection = 'rtl';
  const store = new DocumentStore(project);
  const pageId = project.chapters[0]!.pageIds[0] as PageId;
  const source: CommandSource = 'api';
  const api = createApi({ source, store: () => store, storeImage: stored });
  return { store, pageId, api, page: () => store.project.pages[pageId]!, project: () => store.project };
}

/** Panel bounds in reading order, mm. */
function shapes(project: Project, layout: Page['layout']) {
  const polygons = new Map(computePanels(layout, project.settings).map((p) => [p.id, p.polygon]));
  return panelReadingOrder(layout, liveArea(project.settings), project.settings.readingDirection).map(
    (id) => {
      const b = boundingBox(polygons.get(id)!);
      return [b.x, b.y, b.width, b.height];
    },
  );
}

const compile = (spec: PageSpec, project: Project, page: Page) =>
  compilePageSpec(PageSpecSchema.parse(spec), project, page);

describe('page spec', () => {
  for (const rtl of [false, true]) {
    it(`every built-in template survives compile → decompile → compile (${rtl ? 'rtl' : 'ltr'})`, () => {
      const { project, page } = setup(rtl);
      for (const { id, name } of builtinTemplates()) {
        const first = compile({ template: id }, project(), page());
        const spec = decompilePage({ ...page(), layout: first.layout }, project());
        expect(PageSpecSchema.safeParse(spec).success, name).toBe(true);
        const second = compile(spec, project(), page());
        expect(validateLayout(second.layout, liveArea(project().settings)), name).toEqual([]);
        const [was, is] = [shapes(project(), first.layout), shapes(project(), second.layout)];
        expect(is).toHaveLength(was.length);
        // Shares are written with four decimals, which is hundredths of a millimetre.
        is.flat().forEach((v, i) => expect(Math.abs(v - was.flat()[i]!), name).toBeLessThan(0.05));
        // And the spec itself comes back the same.
        expect(decompilePage({ ...page(), layout: second.layout }, project()), name).toEqual(spec);
      }
    });
  }

  it('random cuts survive decompile → compile', async () => {
    const cut = fc.record({
      panel: fc.nat(20),
      ratio: fc.double({ min: 0.25, max: 0.75, noNaN: true }),
      angle: fc.constantFrom(0, 90, 0, 90, 15, -20, 70),
    });
    let drawn = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(cut, { minLength: 1, maxLength: 7 }), async (cuts) => {
        const { api, page, project } = setup();
        for (const { panel, ratio, angle } of cuts) {
          const { panels } = page().layout;
          // Cuts that leave slivers or meet others at a corner are refused; go on without them.
          await api.splitPanel({ panelId: panels[panel % panels.length]!.id, ratio, angle }).catch(() => {});
        }
        drawn += page().layout.panels.length;
        const spec = decompilePage(page(), project());
        const again = compile(spec, project(), page());
        const [was, is] = [shapes(project(), page().layout), shapes(project(), again.layout)];
        expect(is).toHaveLength(was.length);
        // Reading order can tip over on a hundredth of a millimetre, so look for each panel anywhere.
        const off = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
        for (const panel of was) expect(Math.min(...is.map((p) => off(panel, p)))).toBeLessThan(0.5);
      }),
      { numRuns: 100, endOnFailure: true },
    );
    // Most cuts do work.
    expect(drawn).toBeGreaterThan(250);
  });

  it('reads rows as simple ratios and free layouts as whole lines', () => {
    const { project, page } = setup();
    const specOf = (template: string) =>
      decompilePage({ ...page(), layout: compile({ template }, project(), page()).layout }, project());
    expect(specOf('grid-2x2').rows).toEqual([
      { height: 1, panels: [{ width: 1 }, { width: 1 }] },
      { height: 1, panels: [{ width: 1 }, { width: 1 }] },
    ]);
    expect(specOf('big-top-3').rows).toEqual([
      { height: 3, panels: [{}] },
      { height: 2, panels: [{ width: 1 }, { width: 1 }, { width: 1 }] },
    ]);
    expect(specOf('splash').rows).toEqual([{ panels: [{}] }]);
    expect(specOf('impact').dividers).toHaveLength(2);
    // The corner inset is one bent line.
    expect(specOf('splash-inset').dividers).toHaveLength(1);
    expect(specOf('splash-inset').dividers![0]!.points).toHaveLength(3);
  });

  it('lays out, describes, letters and bleeds a page in one undo step', async () => {
    const { api, pageId, page, project, store } = setup();
    const result = await api.applyPageSpec({
      pageId,
      spec: {
        rows: [
          { height: 2, panels: [{ description: 'The city at dusk', image: 'city.png' }] },
          {
            panels: [
              {
                width: 2,
                balloons: [
                  { text: 'Did you hear that?', speaker: 'Maya', position: 'top-left' },
                  { text: 'Hear what?', speaker: 'Leo', kind: 'whisper' },
                ],
              },
              { balloons: [{ kind: 'sfx', text: 'KRAK', position: 'center' }] },
            ],
          },
        ],
        gutter: 3,
        bleedPanels: [1],
      },
    });
    expect(store.history.entries).toHaveLength(1);
    expect(result.panels).toHaveLength(3);
    expect(result.created).toHaveLength(3);
    const { layout, elements } = page();
    expect(layout.gutter).toBe(3);
    const [top, left, right] = result.panels.map((p) => layout.panels.find((x) => x.id === p.id)!);
    expect(top).toMatchObject({
      notes: 'The city at dusk',
      fill: { type: 'image' },
      extent: { top: 'bleed', left: 'bleed', right: 'bleed', bottom: 'live' },
    });
    expect(result.panels[0]!.bounds.height / result.panels[1]!.bounds.height).toBeGreaterThan(1.9);
    expect(left!.extent.left).toBe('live');
    expect(right!.notes).toBe('');
    expect(elements.map((e) => e.type)).toEqual(['balloon', 'balloon', 'sfx']);
    const area = result.panels[1]!.bounds;
    for (const e of elements.slice(0, 2)) {
      expect(e.x).toBeGreaterThanOrEqual(area.x);
      expect(e.x + e.width).toBeLessThanOrEqual(area.x + area.width + 0.01);
    }

    const { spec } = await api.getPageSpec({ pageId });
    expect(spec).toMatchObject({
      gutter: 3,
      bleedPanels: [1],
      rows: [
        {
          height: 2,
          panels: [{ description: 'The city at dusk', image: Object.keys(project().assets)[0] }],
        },
        {
          height: 1,
          panels: [
            {
              width: 2,
              balloons: [
                { text: 'Did you hear that?', speaker: 'Maya', kind: 'speech', position: 'top-left' },
                { text: 'Hear what?', speaker: 'Leo', kind: 'whisper' },
              ],
            },
            { width: 1, balloons: [{ kind: 'sfx', text: 'KRAK', position: 'center' }] },
          ],
        },
      ],
    });
    // Applying what was read changes nothing that the spec can say.
    await api.applyPageSpec({ pageId, spec });
    expect((await api.getPageSpec({ pageId })).spec).toEqual(spec);
  });

  it('keeps what it does not mention', async () => {
    const { api, pageId, page } = setup();
    await api.applyPageSpec({
      pageId,
      spec: {
        template: 'grid-2x2',
        panels: [
          { description: 'One', image: 'a.png', balloons: [{ text: 'Hi' }] },
          { description: 'Two', balloons: [{ text: 'Ho' }] },
        ],
      },
    });
    const ids = (await api.describeLayout({ pageId })).panels.map((p) => p.id);
    await api.updatePanels({ panelIds: [ids[0]!], border: { width: 2 } });
    await api.setImageFill({ target: ids[0]!, scale: 2 });
    await api.addShape({ pageId, x: 10, y: 10, width: 20, height: 20 });

    const { panels } = await api.applyPageSpec({
      pageId,
      spec: { rows: [{ panels: [{}, { description: '', balloons: [] }, {}] }] },
    });
    const [one, two] = panels.map((p) => page().layout.panels.find((x) => x.id === p.id)!);
    expect(one).toMatchObject({ notes: 'One', border: { width: 2 }, fill: { image: { scale: 2 } } });
    expect(two!.notes).toBe('');
    expect(page().elements.map((e) => ('text' in e ? e.text : e.type))).toEqual(['Hi', 'shape']);

    // With no layout it only fills in the panels there are.
    const before = page().layout.edges;
    await api.applyPageSpec({ pageId, spec: { panels: [{ image: null }, { description: 'New' }] } });
    expect(page().layout.edges).toEqual(before);
    expect(page().layout.panels.find((p) => p.id === one!.id)).toMatchObject({
      notes: 'One',
      fill: { type: 'none' },
    });
    expect(page().layout.panels.find((p) => p.id === two!.id)!.notes).toBe('New');
  });

  it('puts the first panel of a row on the right in manga order', async () => {
    const { api, pageId } = setup(true);
    const { panels } = await api.applyPageSpec({
      pageId,
      spec: { rows: [{ panels: [{ width: 3 }, { width: 1 }] }] },
    });
    expect(panels[0]!.bounds.x).toBeGreaterThan(panels[1]!.bounds.x);
    expect(panels[0]!.bounds.width).toBeGreaterThan(panels[1]!.bounds.width * 2);
  });

  it('draws dividers in any order, with their own gutters', async () => {
    const { api, pageId, page } = setup();
    const { panels } = await api.applyPageSpec({
      pageId,
      spec: {
        dividers: [
          // Hangs from the slanted line below it in the list.
          {
            points: [
              [0.5, 0.45],
              [0.5, 1],
            ],
          },
          {
            points: [
              [0, 0.5],
              [1, 0.4],
            ],
            gutter: 8,
          },
        ],
      },
    });
    expect(panels).toHaveLength(3);
    expect(page().layout.edges.some((e) => e.gutter === 8)).toBe(true);
    const { spec } = await api.getPageSpec({ pageId });
    expect(spec.dividers).toHaveLength(2);
    expect(spec.dividers!.find((d) => d.gutter)).toEqual({
      points: [
        [0, 0.5],
        [1, 0.4],
      ],
      gutter: 8,
    });
  });

  it('joins ends that were written a little off', async () => {
    const { api, pageId } = setup();
    const line = (...points: [number, number][]) => ({ points });
    const { panels } = await api.applyPageSpec({
      pageId,
      spec: { dividers: [line([0, 0.333], [1, 0.333]), line([0.5, 0.336], [0.5, 0.998])] },
    });
    expect(panels).toHaveLength(3);
    const slanted = await api.applyPageSpec({
      pageId,
      spec: { dividers: [line([0, 0.4], [1, 0.55]), line([0.5, 1], [0.45, 0.48])] },
    });
    expect(slanted.panels).toHaveLength(3);
  });

  it('explains what is wrong', async () => {
    const { api, pageId, store } = setup();
    const apply = (spec: unknown) => api.call('applyPageSpec', { pageId, spec });
    await expect(apply({ rows: [{ panels: [] }] })).rejects.toThrow(/spec\.rows\.0\.panels/);
    await expect(apply({ rows: [{ panels: [{}] }], template: 'splash' })).rejects.toThrow(/only one of/);
    await expect(apply({ rows: [{ panels: [{}] }], panels: [{}] })).rejects.toThrow(/each row/);
    await expect(apply({ template: 'nope' })).rejects.toThrow(/no template called "nope"/);
    await expect(apply({ template: 'rows-2', panels: [{}, {}, {}] })).rejects.toThrow(
      /3 panels, but the page has only 2/,
    );
    await expect(apply({ template: 'rows-2', bleedPanels: [3] })).rejects.toThrow(/names panel 3/);
    await expect(
      apply({
        dividers: [
          {
            points: [
              [0.2, 0.2],
              [0.8, 0.8],
            ],
          },
        ],
      }),
    ).rejects.toThrow(/Divider 1 does not reach/);
    expect(store.history.entries).toHaveLength(0);
  });
});
