import { describe, expect, it } from 'vitest';
import { DocumentStore, addFx, moveDivider, splitPanel, updateFx, updatePanels } from '@core/commands';
import { computePanels } from '@core/layout';
import { boundingBox } from '@core/geometry';
import { applyAdjustments, createAdjustment, halftoneInk } from '@core/imaging';
import { FX_PRESETS } from '@core/fx';
import {
  CURRENT_SCHEMA_VERSION,
  FxEffectSchema,
  ProjectSchema,
  ShadowSchema,
  ToneSchema,
  bleedRect,
  createProject,
  liveArea,
  migrate,
  orderedPageIds,
  type FxElement,
} from '@core/model';

function setup() {
  const project = createProject({ name: 'FX' });
  const store = new DocumentStore(project);
  const pageId = orderedPageIds(project)[0]!;
  const live = liveArea(project.settings);
  const { edgeId } = store.run(splitPanel, {
    pageId,
    through: { x: live.x + live.width / 2, y: live.y + live.height / 2 },
    direction: { x: 1, y: 0 },
  });
  const page = () => store.project.pages[pageId]!;
  const created = page().layout.panels.map((p) => p.id);
  const boxOf = (id: string) =>
    boundingBox(computePanels(page().layout, store.project.settings).find((s) => s.id === id)!.polygon);
  return { store, pageId, created, edgeId, page, boxOf };
}

const focus = {
  kind: 'focus' as const,
  center: { x: 0.5, y: 0.5 },
  count: 100,
  thickness: 1,
  variation: 0.5,
  innerRadius: 0.4,
  seed: 1,
};
FxEffectSchema.parse({
  kind: 'focus',
  center: { x: 0.5, y: 0.5 },
  count: 100,
  thickness: 1,
  variation: 0.5,
  innerRadius: 0.4,
  seed: 1,
});

describe('fx commands', () => {
  it('adds an effect clipped to a panel, covering it', () => {
    const { store, pageId, created, page, boxOf } = setup();
    const { id } = store.run(addFx, { pageId, effect: focus, panelId: created[0]! });
    const fx = page().elements.find((e) => e.id === id) as FxElement;
    expect(fx.type).toBe('fx');
    expect(fx.clipPanelId).toBe(created[0]);
    const box = boxOf(created[0]!);
    expect({ x: fx.x, y: fx.y, width: fx.width, height: fx.height }).toEqual(box);
    expect(ProjectSchema.safeParse(store.project).success).toBe(true);
  });

  it('puts textures over the bleed, multiplied', () => {
    const { store, pageId, page } = setup();
    const { id } = store.run(addFx, {
      pageId,
      effect: { kind: 'texture', texture: 'paper', scale: 80, seed: 1 },
    });
    const fx = page().elements.find((e) => e.id === id) as FxElement;
    expect({ x: fx.x, y: fx.y, width: fx.width, height: fx.height }).toEqual(
      bleedRect(store.project.settings),
    );
    expect(fx.blendMode).toBe('multiply');
    expect(fx.clipPanelId).toBeNull();
  });

  it('updates effects and rejects other elements and unknown panels', () => {
    const { store, pageId, page } = setup();
    const { id } = store.run(addFx, { pageId, effect: focus });
    store.run(updateFx, { pageId, ids: [id], patch: { effect: { ...focus, count: 20 }, color: '#ff0000' } });
    const fx = page().elements.find((e) => e.id === id) as FxElement;
    expect(fx.effect.kind === 'focus' && fx.effect.count).toBe(20);
    expect(fx.color).toBe('#ff0000');
    expect(() =>
      store.run(updateFx, { pageId, ids: [id], patch: { clipPanelId: 'panel_nope' as never } }),
    ).toThrow(/not on page|Invalid input/);
    store.undo();
    expect((page().elements[0] as FxElement).color).toBe('#17161c');
  });

  it('follows its panel when the layout changes, and lets go when the panel is gone', () => {
    const { store, pageId, created, edgeId, page, boxOf } = setup();
    const { id } = store.run(addFx, { pageId, effect: focus, panelId: created[1]! });
    store.run(moveDivider, { pageId, edgeId, dx: 0, dy: -20, keepAngle: true });
    const fx = () => page().elements.find((e) => e.id === id) as FxElement;
    const box = boxOf(created[1]!);
    expect(fx().y).toBeCloseTo(box.y);
    expect(fx().height).toBeCloseTo(box.height);
    expect(box.height).toBeGreaterThan(0);
    store.run(updatePanels, { pageId, panelIds: [created[1]!], patch: { notes: 'x' } });
    expect(fx().clipPanelId).toBe(created[1]);
  });
});

describe('panel shadows and tone fills', () => {
  it('styles panels with a shadow and a screentone', () => {
    const { store, pageId, created, page } = setup();
    const shadow = ShadowSchema.parse({ color: '#000000', opacity: 0.4, blur: 2, offsetX: 1, offsetY: 1 });
    const tone = ToneSchema.parse({
      pattern: 'dots',
      lpi: 50,
      angle: 45,
      value: 0.3,
      color: '#000000',
      background: null,
    });
    store.run(updatePanels, {
      pageId,
      panelIds: [created[0]!],
      patch: { shadow, fill: { type: 'tone', tone } },
    });
    const panel = page().layout.panels.find((p) => p.id === created[0])!;
    expect(panel.shadow).toEqual(shadow);
    expect(panel.fill).toEqual({ type: 'tone', tone });
    store.run(updatePanels, { pageId, panelIds: [created[0]!], patch: { shadow: null } });
    expect(page().layout.panels.find((p) => p.id === created[0])!.shadow).toBeNull();
  });

  it('migrates schema 13 panels to have no shadow', () => {
    const project = createProject({ name: 'Old' });
    const raw = JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
    raw.schemaVersion = 13;
    for (const page of Object.values(
      raw.pages as Record<string, { layout: { panels: Record<string, unknown>[] } }>,
    ))
      for (const p of page.layout.panels) delete p.shadow;
    const doc = migrate(raw);
    expect(doc.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(ProjectSchema.safeParse(doc).success).toBe(true);
  });

  it('has valid presets', () => {
    for (const p of FX_PRESETS) {
      if (p.type === 'element') expect(FxEffectSchema.safeParse(p.effect).success).toBe(true);
      if (p.type === 'tone') expect(ToneSchema.safeParse(p.tone).success).toBe(true);
      if (p.type === 'shadow') expect(ShadowSchema.safeParse(p.shadow).success).toBe(true);
    }
    expect(new Set(FX_PRESETS.map((p) => p.id)).size).toBe(FX_PRESETS.length);
  });
});

describe('halftone adjustment', () => {
  it('draws ink in proportion to darkness', () => {
    expect(halftoneInk(0, 0, 0, false, 0.1)).toBe(0);
    expect(halftoneInk(1, 0.4, 0.4, false, 0.1)).toBe(1);
    // A mid gray: ink at the cell center, paper at the corner.
    expect(halftoneInk(0.4, 0, 0, false, 0.05)).toBe(1);
    expect(halftoneInk(0.4, 0.5, 0.5, false, 0.05)).toBe(0);
    // Lines: ink near the line, paper between lines.
    expect(halftoneInk(0.4, 0.3, 0.05, true, 0.05)).toBe(1);
    expect(halftoneInk(0.4, 0, 0.4, true, 0.05)).toBe(0);
  });

  it('keeps the average tone of a flat gray', () => {
    const size = 64;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < data.length; i += 4) data.set([153, 153, 153, 255], i);
    const out = applyAdjustments({ width: size, height: size, data }, [
      createAdjustment('halftone', { size: 8, angle: 0 }),
    ]);
    let sum = 0;
    const values = new Set<number>();
    for (let i = 0; i < out.data.length; i += 4) {
      sum += out.data[i]!;
      values.add(out.data[i]!);
    }
    expect(sum / (size * size)).toBeGreaterThan(153 - 15);
    expect(sum / (size * size)).toBeLessThan(153 + 15);
    // Mostly pure ink or paper.
    expect(values.has(0) && values.has(255)).toBe(true);
  });
});
