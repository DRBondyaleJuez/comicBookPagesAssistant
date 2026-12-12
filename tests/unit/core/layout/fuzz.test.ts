/**
 * Random editing of layouts, as a careless hand would do it: every node drag,
 * divider drag, cut, drawn line and deletion either works and leaves a valid
 * page, or is refused with a reason and changes nothing.
 * FUZZ_STEPS and FUZZ_SEED repeat or extend a run.
 */
import { describe, expect, it } from 'vitest';
import {
  CommandError,
  DocumentStore,
  addDividerPath,
  deleteLayoutNode,
  detachLayoutNode,
  mergePanels,
  moveDivider,
  moveLayoutNodes,
  removeDividers,
  setLayoutGutter,
  splitPanel,
} from '@core/commands';
import { polygonArea, seededRandom } from '@core/geometry';
import {
  builtinTemplates,
  computeLayout,
  extractFaces,
  instantiateLayout,
  validateLayout,
} from '@core/layout';
import {
  createProject,
  defaultSettings,
  liveArea,
  type LayoutGraph,
  type PageId,
  type Point,
} from '@core/model';

const STEPS = Number(process.env.FUZZ_STEPS ?? 10_000);
const SEED = process.env.FUZZ_SEED ?? 'layout';

/** Edits on one page before starting over from a template. */
const SESSION = 100;

const settings = defaultSettings();
const live = liveArea(settings);
const AREA = live.width * live.height;

/** Gutters are cut on an integer grid, so areas (mm²) are off by a little. */
const ROUNDING = 0.1;

const finite = (polygon: readonly Point[]) =>
  polygon.length >= 3 && polygon.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

/** What is wrong with a layout; empty when every face is sound. */
function problems(layout: LayoutGraph): string[] {
  const out = validateLayout(layout, live).map((i) => i.code as string);
  const { faces } = extractFaces(layout, live);
  if (!faces.every((f) => finite(f.polygon) && f.area > 0)) out.push('broken face');
  // The faces cover the page exactly: no holes and no overlaps.
  const covered = faces.reduce((sum, f) => sum + f.area, 0);
  if (Math.abs(covered - AREA) > 1e-3) out.push(`faces cover ${covered} of ${AREA}`);
  if (layout.panels.length !== faces.length) {
    out.push(`${layout.panels.length} panels for ${faces.length} faces`);
  }
  if (new Set(layout.panels.map((p) => p.id)).size !== layout.panels.length) out.push('repeated panel id');
  for (const panel of computeLayout(layout, live).panels) {
    if (!finite(panel.polygon)) out.push('broken panel');
    else if (polygonArea(panel.polygon) > polygonArea(panel.face) + ROUNDING)
      out.push(`panel ${polygonArea(panel.polygon)} larger than its face ${polygonArea(panel.face)}`);
  }
  return out;
}

describe('layout fuzzing', () => {
  it(`survives ${STEPS} random edits`, { timeout: 60_000 + STEPS * 20 }, () => {
    const random = seededRandom(SEED);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const between = (a: number, b: number) => a + (b - a) * random();
    /** Mostly on the page, sometimes past its edge. */
    const anywhere = (): Point => ({
      x: live.x + live.width * between(-0.15, 1.15),
      y: live.y + live.height * between(-0.15, 1.15),
    });
    const templates = builtinTemplates();
    const counts = { done: 0, refused: 0 };
    let store!: DocumentStore;
    let pageId!: PageId;

    function setup() {
      const project = createProject({ name: 'Fuzz', settings, pagesPerChapter: 1 });
      const id = project.chapters[0]!.pageIds[0]!;
      project.pages[id]!.layout = instantiateLayout(pick(templates).layout, live, settings.defaultGutter);
      store = new DocumentStore(project);
      return id;
    }

    function edit(layout: LayoutGraph): unknown {
      const roll = random();
      const { nodes, edges } = layout;
      if (nodes.length && roll < 0.6) {
        // The main case: one node, or a few at once, dragged near or far.
        const reach = pick([1, 8, 60]);
        const moves = Array.from({ length: random() < 0.8 ? 1 : 3 }, () => {
          const node = pick(nodes);
          const from = computeLayout(layout, live).positions.get(node.id)!;
          const to =
            random() < 0.15
              ? anywhere()
              : { x: from.x + between(-reach, reach), y: from.y + between(-reach, reach) };
          return { nodeId: node.id, ...to };
        });
        return store.run(moveLayoutNodes, { pageId, moves });
      }
      if (edges.length && roll < 0.7) {
        return store.run(moveDivider, {
          pageId,
          edgeId: pick(edges).id,
          dx: between(-40, 40),
          dy: between(-40, 40),
          keepAngle: random() < 0.5,
        });
      }
      if (roll < 0.8) {
        const angle = between(0, Math.PI);
        return store.run(splitPanel, {
          pageId,
          through: anywhere(),
          direction: { x: Math.cos(angle), y: Math.sin(angle) },
        });
      }
      if (roll < 0.87) {
        const points = Array.from({ length: 2 + Math.floor(random() * 3) }, anywhere);
        return store.run(addDividerPath, { pageId, points, snap: pick([0, 2, 10]) });
      }
      if (nodes.length && roll < 0.91) {
        return store.run(detachLayoutNode, { pageId, nodeId: pick(nodes).id });
      }
      if (nodes.length && roll < 0.94) {
        return store.run(deleteLayoutNode, { pageId, nodeId: pick(nodes).id });
      }
      if (edges.length && roll < 0.96) {
        return store.run(removeDividers, { pageId, edgeIds: [pick(edges).id] });
      }
      if (layout.panels.length > 1 && roll < 0.98) {
        return store.run(mergePanels, {
          pageId,
          panelIds: [pick(layout.panels).id, pick(layout.panels).id],
        });
      }
      return store.run(setLayoutGutter, { pageId, gutter: between(0, 8) });
    }

    for (let step = 0; step < STEPS; step++) {
      if (step % SESSION === 0) pageId = setup();
      const before = store.project;
      try {
        edit(before.pages[pageId]!.layout);
        counts.done++;
      } catch (err) {
        // A refusal has a reason and leaves the document alone; anything else is a bug.
        if (!(err instanceof CommandError)) throw new Error(`Step ${step} (seed ${SEED})`, { cause: err });
        expect(store.project).toBe(before);
        counts.refused++;
        continue;
      }
      const found = problems(store.project.pages[pageId]!.layout);
      if (found.length) expect.fail(`Step ${step} (seed ${SEED}): ${found.join(', ')}`);
    }
    if (process.env.FUZZ_STEPS) console.log(counts);
    // Most edits have to go through, or the test proves little.
    expect(counts.done).toBeGreaterThan(STEPS * 0.4);
  });
});
