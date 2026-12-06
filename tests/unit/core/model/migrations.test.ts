import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, MigrationError, createProject, loadProject, migrate } from '@core/model';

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
