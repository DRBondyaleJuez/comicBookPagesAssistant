import { describe, expect, it } from 'vitest';
import { ByteLru, FrameStats, imageLevels, pickLevel } from '@core/perf';
import { generateLargeProject } from '@core/sample';
import { ProjectSchema, pageCount, type AssetId, type AssetRef } from '@core/model';

describe('ByteLru', () => {
  it('evicts the least recently used entries over budget', () => {
    const evicted: string[] = [];
    const lru = new ByteLru<string, number>(
      10,
      (v) => v,
      (k) => evicted.push(k),
    );
    lru.set('a', 4);
    lru.set('b', 4);
    lru.get('a');
    lru.set('c', 4);
    expect(evicted).toEqual(['b']);
    expect([...lru.keys()]).toEqual(['a', 'c']);
    expect(lru.bytes).toBe(8);
  });

  it('keeps protected entries, even over budget', () => {
    const lru = new ByteLru<string, number>(5, (v) => v);
    lru.set('page', 4);
    lru.set('also-page', 4, (k) => k.includes('page'));
    expect(lru.size).toBe(2);
    expect(lru.bytes).toBe(8);
    expect(lru.trim()).toBe(1);
    expect([...lru.keys()]).toEqual(['also-page']);
  });

  it('replaces, deletes and clears with callbacks', () => {
    const evicted: number[] = [];
    const lru = new ByteLru<string, number>(
      100,
      (v) => v,
      (_k, v) => evicted.push(v),
    );
    lru.set('a', 1);
    lru.set('a', 2);
    expect(lru.bytes).toBe(2);
    expect(lru.peek('a')).toBe(2);
    lru.set('b', 3);
    expect(lru.delete('a')).toBe(true);
    lru.clear();
    expect(evicted).toEqual([1, 2, 3]);
    expect(lru.size).toBe(0);
  });
});

describe('image levels', () => {
  it('halves from the screen maximum down to the floor', () => {
    expect(imageLevels(6000)).toEqual([2560, 1280, 640, 320]);
    expect(imageLevels(1000)).toEqual([1000, 500]);
    expect(imageLevels(200)).toEqual([200]);
  });

  it('picks the smallest level that covers what is shown', () => {
    expect(pickLevel(6000, 300)).toBe(320);
    expect(pickLevel(6000, 321)).toBe(640);
    expect(pickLevel(6000, 2000)).toBe(2560);
    expect(pickLevel(6000, 9000)).toBe(2560);
    expect(pickLevel(1000, 400)).toBe(500);
  });
});

describe('FrameStats', () => {
  it('reports mean, percentiles and fps over a rolling window', () => {
    const f = new FrameStats(4);
    for (const ms of [10, 20, 30, 40, 50]) f.add(ms);
    expect(f.count).toBe(4);
    expect(f.mean).toBe(35);
    expect(f.percentile(0.5)).toBe(30);
    expect(f.max).toBe(50);
    expect(f.countOver(35)).toBe(2);
    expect(f.fps).toBeCloseTo(1000 / 35);
  });
});

describe('large generated project', () => {
  it('has the pages asked for and uses every image', () => {
    const assets: AssetRef[] = Array.from({ length: 2000 }, (_, i) => ({
      id: `ast_perf${String(i).padStart(8, '0')}` as AssetId,
      hash: i.toString(16).padStart(64, '0'),
      name: `image-${i}.jpg`,
      mime: 'image/jpeg',
      bytes: 100_000,
      width: 1600,
      height: 1200,
      hasAlpha: false,
      createdAt: new Date().toISOString(),
    }));
    const project = generateLargeProject(assets, { pages: 300 });
    expect(pageCount(project)).toBe(300);
    expect(project.chapters).toHaveLength(10);
    expect(ProjectSchema.safeParse(project).success).toBe(true);
    const used = new Set(
      Object.values(project.pages).flatMap((p) =>
        p.layout.panels.flatMap((panel) => (panel.fill.type === 'image' ? [panel.fill.image.assetId] : [])),
      ),
    );
    expect(used.size).toBe(2000);
  });
});
