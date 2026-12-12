import { describe, expect, it } from 'vitest';
import {
  HEAVY_BYTES,
  VERY_HEAVY_BYTES,
  bytesAt,
  cbpmEstimate,
  estimateImages,
  fitSample,
  hammingDistance,
  heavyStacks,
  pageContentKey,
  projectWeight,
  samplePages,
  similarAssets,
  utf8Length,
  weightLevel,
  weightSuggestions,
} from '@core/metrics';
import {
  createImageFill,
  createProject,
  loadProject,
  newId,
  orderedPageIds,
  type AssetId,
  type AssetRef,
  type Project,
} from '@core/model';

const HASH = (c: string) => c.repeat(64);

function asset(id: string, hash: string, overrides: Partial<AssetRef> = {}): AssetRef {
  return {
    id: id as AssetId,
    hash,
    name: id,
    mime: 'image/jpeg',
    bytes: 1000,
    width: 2000,
    height: 3000,
    hasAlpha: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Three pages: an image shared by pages 1 and 2, another only on page 3, one unused, one duplicate file. */
function fixture(): Project {
  const p = createProject({ name: 'Weights', chapters: 2, pagesPerChapter: 2 });
  p.assets = {
    ast_shared000001: asset('ast_shared000001', HASH('a'), { bytes: 9000 }),
    ast_solo00000001: asset('ast_solo00000001', HASH('b'), { bytes: 3000 }),
    ast_unused000001: asset('ast_unused000001', HASH('c'), { bytes: 500 }),
    ast_copy00000001: asset('ast_copy00000001', HASH('a'), { bytes: 9000 }),
  };
  p.fonts.push({ id: 'fnt_mine00000001', family: 'Mine', source: 'user', hash: HASH('f'), bytes: 4000 });
  const [p1, p2, p3] = orderedPageIds(p).map((id) => p.pages[id]!);
  p1!.layout.panels[0]!.fill = { type: 'image', image: createImageFill('ast_shared000001' as AssetId) };
  p2!.background = { type: 'image', image: createImageFill('ast_shared000001' as AssetId) };
  p3!.layout.panels[0]!.fill = { type: 'image', image: createImageFill('ast_solo00000001' as AssetId) };
  return loadProject(p);
}

describe('project weight', () => {
  it('counts each stored file once and splits shared images between pages', () => {
    const project = fixture();
    const w = projectWeight(project);
    expect(w.json).toBe(utf8Length(JSON.stringify(project)));
    expect(w.images).toBe(9000 + 3000 + 500);
    expect(w.fonts).toBe(4000);
    expect(w.total).toBe(w.json + w.images + w.fonts);

    const [p1, p2, p3, p4] = w.pages;
    expect(p1!.images).toBe(4500);
    expect(p2!.images).toBe(4500);
    expect(p3!.images).toBe(3000);
    expect(p4!.images).toBe(0);
    expect(p1!.total).toBe(p1!.json + 4500);
    expect(w.chapters.map((c) => c.total)).toEqual([p1!.total + p2!.total, p3!.total + p4!.total]);

    expect(w.assets[0]!.bytes).toBe(9000);
    expect(w.assets.find((a) => a.id === 'ast_copy00000001')!.sameFileAs).toBe('ast_shared000001');
    // The copy shares its file with a used image, so only the truly unused one is listed.
    expect(w.unused.map((a) => a.id)).toEqual(['ast_unused000001']);
    expect(w.unusedBytes).toBe(500);
  });

  it('measures UTF-8 like the browser', () => {
    for (const text of ['abc', 'héllo', '漫画', 'emoji 🎉', '']) {
      expect(utf8Length(text)).toBe(new TextEncoder().encode(text).byteLength);
    }
  });

  it('grades the total', () => {
    expect(weightLevel(10)).toBe('light');
    expect(weightLevel(HEAVY_BYTES)).toBe('heavy');
    expect(weightLevel(VERY_HEAVY_BYTES)).toBe('very-heavy');
  });

  it('keys page content on the page, the page size and its images', () => {
    const project = fixture();
    const id = orderedPageIds(project)[0]!;
    const key = pageContentKey(project, id);
    expect(pageContentKey(structuredClone(project), id)).toBe(key);
    const titled = structuredClone(project);
    titled.pages[id]!.title = 'New';
    expect(pageContentKey(titled, id)).not.toBe(key);
    const swapped = structuredClone(project);
    swapped.assets.ast_shared000001!.hash = HASH('d');
    expect(pageContentKey(swapped, id)).not.toBe(key);
    const resized = structuredClone(project);
    resized.settings.width += 10;
    expect(pageContentKey(resized, id)).not.toBe(key);
  });
});

describe('suggestions', () => {
  it('offers to remove unused images, downscale huge ones, convert opaque PNGs and bake long stacks', () => {
    const project = fixture();
    project.assets.ast_solo00000001 = asset('ast_solo00000001', HASH('b'), {
      mime: 'image/png',
      bytes: 12_000_000,
      width: 3000,
      height: 4500,
    });
    project.assets.ast_shared000001 = asset('ast_shared000001', HASH('a'), {
      bytes: 50_000_000,
      width: 20000,
      height: 30000,
    });
    const id = orderedPageIds(project)[3]!;
    const adjustments = Array.from({ length: 4 }, () => ({
      id: newId('adjustment'),
      type: 'brightness' as const,
      enabled: true,
      params: {},
    }));
    project.pages[id]!.background = {
      type: 'image',
      image: { ...createImageFill('ast_solo00000001' as AssetId), adjustments },
    };
    const w = projectWeight(project);
    const s = weightSuggestions(project, w);
    expect(s.map((x) => x.kind)).toEqual(['removeUnused', 'downscale', 'toJpeg', 'bake']);
    const [remove, shrink, jpeg, bake] = s;
    expect(remove).toMatchObject({ assetIds: ['ast_unused000001'], saves: 500 });
    expect(shrink).toMatchObject({ assetIds: ['ast_shared000001'] });
    expect(shrink!.saves).toBeGreaterThan(40_000_000);
    expect(jpeg).toMatchObject({ assetIds: ['ast_solo00000001'] });
    expect(jpeg!.saves).toBe(12_000_000 - Math.round(3000 * 4500 * 0.35));
    expect(bake).toMatchObject({ targets: [{ pageId: id, target: { kind: 'background' }, adjustments: 4 }] });
    expect(heavyStacks(project, 5)).toEqual([]);
  });

  it('suggests nothing for a tidy comic', () => {
    const project = createProject({ name: 'Tidy' });
    expect(weightSuggestions(project, projectWeight(project))).toEqual([]);
  });

  it('finds different files that look alike', () => {
    expect(hammingDistance('ffff0000ffff0000', 'ffff0000ffff0000')).toBe(0);
    expect(hammingDistance('ffff0000ffff0000', 'fffe0000ffff0001')).toBe(2);
    const assets = [
      { id: 'ast_1' as AssetId, hash: 'h1', width: 100, height: 50, sameFileAs: null },
      { id: 'ast_2' as AssetId, hash: 'h2', width: 100, height: 50, sameFileAs: null },
      { id: 'ast_3' as AssetId, hash: 'h3', width: 100, height: 50, sameFileAs: null },
      { id: 'ast_4' as AssetId, hash: 'h4', width: 200, height: 50, sameFileAs: null },
    ];
    const prints = new Map([
      ['h1', 'ffff0000ffff0000'],
      ['h2', 'ffff0000ffff0003'],
      ['h3', '0000ffff0000ffff'],
      ['h4', 'ffff0000ffff0000'],
    ]);
    expect(similarAssets(assets, prints)).toEqual([['ast_1', 'ast_2']]);
  });
});

describe('export estimates', () => {
  it('fits bytes = a · pixels^k through two samples and extrapolates', () => {
    const sample = { low: { pixels: 1000, bytes: 1000 }, high: { pixels: 4000, bytes: 2000 } };
    expect(fitSample(sample).k).toBeCloseTo(0.5);
    expect(bytesAt(sample, 16000)).toBeCloseTo(4000);
    // k stays between 0.5 and 1 however odd the samples are.
    expect(fitSample({ low: { pixels: 1000, bytes: 100 }, high: { pixels: 2000, bytes: 1000 } }).k).toBe(1);
    expect(fitSample({ low: { pixels: 1000, bytes: 1000 }, high: { pixels: 2000, bytes: 900 } }).k).toBe(0.5);
    expect(estimateImages([sample, sample], 10, 16000)).toBe(40000);
    expect(estimateImages([], 10, 16000)).toBe(0);
  });

  it('samples pages spread through the comic', () => {
    expect(samplePages([1, 2, 3], 4)).toEqual([1, 2, 3]);
    expect(samplePages([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4)).toEqual([1, 4, 7, 10]);
  });

  it('estimates a .cbpm from the stored files and the compressed document', () => {
    expect(cbpmEstimate({ json: 100_000, images: 5000, fonts: 1000 })).toBe(18_000 + 6000 + 1024);
  });
});
