import { defaultBalloonLook } from './elements';
import { defaultTextStyles } from './factories';
import { CURRENT_SCHEMA_VERSION, ProjectSchema, type BalloonKind, type Project } from './schema';

export interface Migration {
  /** Version this migration upgrades from; it produces from + 1. */
  from: number;
  description: string;
  migrate: (doc: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * Ordered list of migrations. Add one entry each time CURRENT_SCHEMA_VERSION goes up,
 * and never edit a released migration.
 */
export const MIGRATIONS: Migration[] = [
  {
    from: 0,
    description: 'Pre-release documents had no schemaVersion field.',
    migrate: (doc) => ({ ...doc, schemaVersion: 1 }),
  },
  {
    from: 1,
    description: 'Projects gained project-wide guides.',
    migrate: (doc) => ({ ...doc, guides: { vertical: [], horizontal: [] }, schemaVersion: 2 }),
  },
  {
    from: 2,
    description: 'Panels gained border effects (inked jitter, double line).',
    migrate: (doc) => {
      type Layout = { panels?: Record<string, unknown>[] };
      const upgrade = (layout: Layout | undefined) => ({
        ...layout,
        panels: (layout?.panels ?? []).map((p) => ({ borderEffect: { rough: 0, double: false }, ...p })),
      });
      const pages = (doc.pages ?? {}) as Record<string, { layout?: Layout }>;
      const templates = (doc.templates ?? []) as { layout?: Layout }[];
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [id, { ...page, layout: upgrade(page.layout) }]),
        ),
        templates: templates.map((t) => ({ ...t, layout: upgrade(t.layout) })),
        schemaVersion: 3,
      };
    },
  },
  {
    from: 3,
    description: 'Shapes gained Bézier curves, blend modes, drop shadows and knockout outlines.',
    migrate: (doc) => {
      type Raw = Record<string, unknown> & { type?: string; children?: Raw[] };
      const upgrade = (elements: Raw[] | undefined): Raw[] =>
        (elements ?? []).map((e) =>
          e.type === 'shape'
            ? { curves: [], closed: true, blendMode: 'normal', shadow: null, knockout: false, ...e }
            : e.type === 'group'
              ? { ...e, children: upgrade(e.children) }
              : e,
        );
      const pages = (doc.pages ?? {}) as Record<string, { elements?: Raw[] }>;
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [id, { ...page, elements: upgrade(page.elements) }]),
        ),
        schemaVersion: 4,
      };
    },
  },
  {
    from: 4,
    description: 'Floating images gained lock-aspect and break-out masks.',
    migrate: (doc) => {
      type Raw = Record<string, unknown> & { type?: string; children?: Raw[] };
      const upgrade = (elements: Raw[] | undefined): Raw[] =>
        (elements ?? []).map((e) =>
          e.type === 'image'
            ? { lockAspect: true, mask: null, ...e }
            : e.type === 'group'
              ? { ...e, children: upgrade(e.children) }
              : e,
        );
      const pages = (doc.pages ?? {}) as Record<string, { elements?: Raw[] }>;
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [id, { ...page, elements: upgrade(page.elements) }]),
        ),
        schemaVersion: 5,
      };
    },
  },
  {
    from: 5,
    description: 'Text gained shadows and project text styles; letter spacing became a share of the size.',
    migrate: (doc) => {
      type Raw = Record<string, unknown> & { type?: string; children?: Raw[]; style?: Raw };
      const style = (s: Raw | undefined): Raw | undefined =>
        s && {
          shadow: null,
          ...s,
          // Letter spacing used to be in mm; nothing set it, so start from none.
          letterSpacing: 0,
        };
      const upgrade = (elements: Raw[] | undefined): Raw[] =>
        (elements ?? []).map((e) =>
          e.type === 'text' || e.type === 'balloon'
            ? { ...e, style: style(e.style) }
            : e.type === 'group'
              ? { ...e, children: upgrade(e.children) }
              : e,
        );
      const pages = (doc.pages ?? {}) as Record<string, { elements?: Raw[] }>;
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [id, { ...page, elements: upgrade(page.elements) }]),
        ),
        textStyles: doc.textStyles ?? defaultTextStyles(),
        schemaVersion: 6,
      };
    },
  },
  {
    from: 6,
    description:
      'Balloons gained auto-size, outline looks, shadows and links; projects gained balloon defaults.',
    migrate: (doc) => {
      type Raw = Record<string, unknown> & { type?: string; kind?: string; children?: Raw[] };
      const upgrade = (elements: Raw[] | undefined): Raw[] =>
        (elements ?? []).map((e) =>
          e.type === 'balloon'
            ? {
                // Existing balloons keep the size they were given.
                autoSize: false,
                aspect: 1.6,
                look: defaultBalloonLook((e.kind ?? 'speech') as BalloonKind),
                shadow: null,
                link: null,
                ...e,
              }
            : e.type === 'group'
              ? { ...e, children: upgrade(e.children) }
              : e,
        );
      const pages = (doc.pages ?? {}) as Record<string, { elements?: Raw[] }>;
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [id, { ...page, elements: upgrade(page.elements) }]),
        ),
        balloonStyles: doc.balloonStyles ?? {},
        schemaVersion: 7,
      };
    },
  },
  {
    from: 7,
    description: 'Text boxes can be contained in or clipped by panels; projects gained placement defaults.',
    migrate: (doc) => {
      type Raw = Record<string, unknown> & { type?: string; children?: Raw[] };
      const upgrade = (elements: Raw[] | undefined): Raw[] =>
        (elements ?? []).map((e) =>
          e.type === 'text'
            ? { containment: 'float', ...e }
            : e.type === 'group'
              ? { ...e, children: upgrade(e.children) }
              : e,
        );
      const pages = (doc.pages ?? {}) as Record<string, { elements?: Raw[] }>;
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [id, { ...page, elements: upgrade(page.elements) }]),
        ),
        containmentDefaults: doc.containmentDefaults ?? {},
        schemaVersion: 8,
      };
    },
  },
  {
    from: 8,
    description: 'SFX lettering elements were added (nothing to change).',
    migrate: (doc) => ({ ...doc, schemaVersion: 9 }),
  },
  {
    from: 9,
    description: 'Pages gained a hand-made reading order; projects gained word-count limits.',
    migrate: (doc) => {
      const pages = (doc.pages ?? {}) as Record<string, Record<string, unknown>>;
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [
            id,
            { readingOrder: { panels: [], lettering: [] }, ...page },
          ]),
        ),
        wordLimits: doc.wordLimits ?? { balloon: 25, page: 210 },
        schemaVersion: 10,
      };
    },
  },
  {
    from: 10,
    description: 'Projects gained saved export presets.',
    migrate: (doc) => ({ ...doc, exportPresets: doc.exportPresets ?? [], schemaVersion: 11 }),
  },
  {
    from: 11,
    description: 'Export settings gained PDF and CBZ options.',
    migrate: (doc) => ({
      ...doc,
      exportPresets: ((doc.exportPresets ?? []) as { settings: Record<string, unknown> }[]).map((p) => ({
        ...p,
        settings: {
          pageImage: 'jpeg',
          cropMarks: false,
          spreads: false,
          author: '',
          documentName: '{project}',
          ...p.settings,
        },
      })),
      schemaVersion: 12,
    }),
  },
  {
    from: 12,
    description: 'Settings gained where spreads start (the first page alone by default).',
    migrate: (doc) => ({
      ...doc,
      settings: { firstPageAlone: true, ...(doc.settings as Record<string, unknown>) },
      schemaVersion: 13,
    }),
  },
  {
    from: 13,
    description: 'Panels gained drop shadows.',
    migrate: (doc) => {
      type Layout = { panels?: Record<string, unknown>[] };
      const upgrade = (layout: Layout | undefined) => ({
        ...layout,
        panels: (layout?.panels ?? []).map((p) => ({ shadow: null, ...p })),
      });
      const pages = (doc.pages ?? {}) as Record<string, { layout?: Layout }>;
      const templates = (doc.templates ?? []) as { layout?: Layout }[];
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [id, { ...page, layout: upgrade(page.layout) }]),
        ),
        templates: templates.map((t) => ({ ...t, layout: upgrade(t.layout) })),
        schemaVersion: 14,
      };
    },
  },
  {
    from: 14,
    description:
      'One gradient for every fill (2–8 stops, linear or radial), text box backgrounds and saved gradients.',
    migrate: (doc) => {
      type Raw = Record<string, unknown>;
      const base = { angle: 90, center: { x: 0.5, y: 0.5 }, radius: 1 };
      const upgradeFill = (fill: unknown): unknown => {
        const f = fill as (Raw & { type?: string }) | undefined;
        // Shapes, panels and balloons had two colors; SFX had stops.
        if (f?.type === 'gradient' && !f.stops) {
          const stops = [
            { offset: 0, color: f.from },
            { offset: 1, color: f.to },
          ];
          return { type: 'gradient', ...base, kind: 'linear', stops, angle: f.angle };
        }
        if (f?.type === 'linear' || f?.type === 'radial') {
          const stops = [...(f.stops as { offset: number }[])].sort((a, b) => a.offset - b.offset);
          return {
            type: 'gradient',
            ...base,
            kind: f.type,
            stops,
            ...(f.type === 'linear' && { angle: f.angle }),
          };
        }
        return fill;
      };
      const withFill = <T extends Raw>(o: T): T => ('fill' in o ? { ...o, fill: upgradeFill(o.fill) } : o);
      const upgradeLayout = (layout: Raw | undefined) =>
        layout && { ...layout, panels: ((layout.panels ?? []) as Raw[]).map(withFill) };
      const upgradeElement = (e: Raw): Raw => {
        if (e.type === 'group') return { ...e, children: ((e.children ?? []) as Raw[]).map(upgradeElement) };
        if (e.type === 'text') return { fill: { type: 'none' }, ...e };
        return withFill(e);
      };
      const pages = (doc.pages ?? {}) as Record<string, Raw>;
      return {
        ...doc,
        pages: Object.fromEntries(
          Object.entries(pages).map(([id, page]) => [
            id,
            {
              ...page,
              background: upgradeFill(page.background),
              layout: upgradeLayout(page.layout as Raw | undefined),
              elements: ((page.elements ?? []) as Raw[]).map(upgradeElement),
            },
          ]),
        ),
        templates: ((doc.templates ?? []) as Raw[]).map((t) => ({
          ...t,
          layout: upgradeLayout(t.layout as Raw | undefined),
        })),
        balloonStyles: Object.fromEntries(
          Object.entries((doc.balloonStyles ?? {}) as Record<string, Raw>).map(([k, s]) => [k, withFill(s)]),
        ),
        gradients: [],
        schemaVersion: 15,
      };
    },
  },
];

export class MigrationError extends Error {}

function versionOf(doc: Record<string, unknown>): number {
  const v = doc.schemaVersion;
  if (v === undefined) return 0;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw new MigrationError(`Invalid schemaVersion: ${String(v)}`);
  }
  return v;
}

/** Upgrades a parsed JSON document to the current schema without validating it. */
export function migrate(json: unknown, migrations: Migration[] = MIGRATIONS): Record<string, unknown> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    throw new MigrationError('A project document must be a JSON object');
  }
  let doc = json as Record<string, unknown>;
  let version = versionOf(doc);
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new MigrationError(
      `This file was made by a newer version of the app (schema ${version}; this app reads up to ${CURRENT_SCHEMA_VERSION}).`,
    );
  }
  while (version < CURRENT_SCHEMA_VERSION) {
    const step = migrations.find((m) => m.from === version);
    if (!step) throw new MigrationError(`No migration from schema version ${version}`);
    doc = step.migrate(doc);
    const next = versionOf(doc);
    if (next !== version + 1) {
      throw new MigrationError(`Migration from ${version} produced version ${next}, expected ${version + 1}`);
    }
    version = next;
  }
  return doc;
}

/** Migrates and validates; throws a ZodError or MigrationError on bad input. */
export function loadProject(json: unknown): Project {
  return ProjectSchema.parse(migrate(json));
}
