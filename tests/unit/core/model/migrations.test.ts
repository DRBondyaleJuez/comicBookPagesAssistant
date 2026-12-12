import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  MigrationError,
  createBalloonElement,
  createGroupElement,
  createProject,
  createSfxElement,
  createShapeElement,
  createTextElement,
  loadProject,
  migrate,
} from '@core/model';

describe('migrations', () => {
  it('upgrades documents without a schemaVersion', () => {
    const { schemaVersion: _drop, ...legacy } = createProject({ name: 'Legacy' });
    const loaded = loadProject(JSON.parse(JSON.stringify(legacy)));
    expect(loaded.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loaded.name).toBe('Legacy');
  });

  it('adds project guides when upgrading from schema 1', () => {
    const { guides: _drop, ...v1 } = { ...createProject({ name: 'V1' }), schemaVersion: 1 };
    const loaded = loadProject(JSON.parse(JSON.stringify(v1)));
    expect(loaded.guides).toEqual({ vertical: [], horizontal: [] });
  });

  it('adds border effects to panels when upgrading from schema 2', () => {
    const project = createProject({ name: 'V2' });
    const v2 = JSON.parse(JSON.stringify({ ...project, schemaVersion: 2 }));
    for (const page of Object.values(v2.pages) as { layout: { panels: Record<string, unknown>[] } }[]) {
      for (const panel of page.layout.panels) delete panel.borderEffect;
    }
    const loaded = loadProject(v2);
    for (const page of Object.values(loaded.pages)) {
      for (const panel of page.layout.panels) expect(panel.borderEffect).toEqual({ rough: 0, double: false });
    }
  });

  it('turns two-color and SFX gradients into the shared gradient (schema 15)', () => {
    const project = createProject({ name: 'Old' });
    const box = { x: 0, y: 0, width: 10, height: 10 };
    const old = JSON.parse(JSON.stringify(project));
    old.schemaVersion = 14;
    delete old.gradients;
    const two = { type: 'gradient', from: '#ff0000', to: '#0000ff', angle: 30 };
    const raw = (e: object, change: object) => ({ ...JSON.parse(JSON.stringify(e)), ...change });
    const text = raw(createTextElement(box, 'Hi'), {});
    delete text.fill;
    const stops = [
      { offset: 1, color: '#222222' },
      { offset: 0.2, color: '#111111' },
    ];
    const pageId = Object.keys(old.pages)[0]!;
    const page = old.pages[pageId];
    page.background = two;
    page.layout.panels[0].fill = two;
    page.elements = [
      raw(createGroupElement([createShapeElement(box, 'rect')]), {
        children: [raw(createShapeElement(box, 'rect'), { fill: two }), text],
      }),
      raw(createSfxElement(box, 'A'), { fill: { type: 'linear', stops, angle: 15 } }),
      raw(createSfxElement(box, 'B'), { fill: { type: 'radial', stops } }),
    ];
    const { look, padding, aspect, stroke } = createBalloonElement(box, '');
    old.balloonStyles = { speech: { fill: two, stroke, padding, look, aspect, shadow: null } };

    const loaded = loadProject(old);
    const shared = {
      type: 'gradient',
      kind: 'linear',
      stops: [
        { offset: 0, color: '#ff0000' },
        { offset: 1, color: '#0000ff' },
      ],
      angle: 30,
      center: { x: 0.5, y: 0.5 },
      radius: 1,
    };
    const migrated = Object.values(loaded.pages).find((p) => p.id === pageId)!;
    expect(migrated.background).toEqual(shared);
    expect(migrated.layout.panels[0]!.fill).toEqual(shared);
    const [group, linear, radial] = migrated.elements;
    const children = group!.type === 'group' ? group!.children : [];
    expect(children[0]).toMatchObject({ fill: shared });
    expect(children[1]).toMatchObject({ type: 'text', fill: { type: 'none' } });
    expect(linear).toMatchObject({ fill: { type: 'gradient', kind: 'linear', angle: 15 } });
    expect(radial).toMatchObject({
      fill: { type: 'gradient', kind: 'radial', radius: 1, stops: [stops[1], stops[0]] },
    });
    expect(loaded.balloonStyles.speech!.fill).toEqual(shared);
    expect(loaded.gradients).toEqual([]);
  });

  it('leaves current documents unchanged', () => {
    const project = createProject({ name: 'Current' });
    expect(loadProject(structuredClone(project))).toEqual(project);
  });

  it('refuses documents from a newer version', () => {
    expect(() => migrate({ schemaVersion: CURRENT_SCHEMA_VERSION + 1 })).toThrow(MigrationError);
  });

  it('refuses non-objects and bad versions', () => {
    expect(() => migrate(null)).toThrow(MigrationError);
    expect(() => migrate([])).toThrow(MigrationError);
    expect(() => migrate({ schemaVersion: 'one' })).toThrow(MigrationError);
  });

  it('detects a broken migration chain', () => {
    expect(() => migrate({}, [])).toThrow(/No migration from schema version 0/);
    expect(() =>
      migrate({}, [{ from: 0, description: 'bad', migrate: (d) => ({ ...d, schemaVersion: 5 }) }]),
    ).toThrow(/expected 1/);
  });
});
