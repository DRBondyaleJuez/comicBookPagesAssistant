import {
  addChapter,
  addElements,
  addPage,
  applyLayoutTemplate,
  DocumentStore,
  renameChapter,
  setChapterSynopsis,
  setPageStatus,
  setPageTitle,
  updatePanels,
} from '../commands';
import { boundingBox } from '../geometry/vec';
import { builtinTemplates, computePanels, panelReadingOrder } from '../layout';
import {
  createBalloonElement,
  createProject,
  createSfxElement,
  createShapeElement,
  createTextElement,
  defaultSettings,
  liveArea,
  orderedPageIds,
  type BalloonKind,
  type Element,
  type PageId,
  type PageStatus,
  type Project,
  type Rect,
} from '../model';

/** One balloon, caption, SFX or shape, placed relative to a panel box (0..1). */
type Item =
  | { kind: 'balloon'; balloon: BalloonKind; text: string; at: [number, number]; width?: number }
  | {
      kind: 'sfx';
      text: string;
      at: [number, number];
      size: [number, number];
      font: string;
      rotation?: number;
      warp?: 'arc' | 'shake' | 'bulge' | 'wave';
    }
  | { kind: 'burst'; at: [number, number]; size: [number, number]; from: string; to: string }
  | { kind: 'title'; text: string; at: [number, number]; size: [number, number] };

interface SamplePage {
  title: string;
  template: string;
  status: PageStatus;
  /** Panel tints in reading order. */
  tints?: string[];
  /** Items per panel, in reading order. */
  panels: Item[][];
}

const PAGES: SamplePage[][] = [
  [
    {
      title: 'Cover',
      template: 'splash',
      status: 'done',
      tints: ['#1d2340'],
      panels: [
        [
          { kind: 'burst', at: [0.5, 0.42], size: [0.8, 0.5], from: '#ffe14a', to: '#ff5a1a' },
          { kind: 'title', text: 'THE LAST SIGNAL', at: [0.5, 0.14], size: [0.9, 0.12] },
          {
            kind: 'sfx',
            text: 'KRAKOOM!',
            at: [0.5, 0.42],
            size: [0.62, 0.16],
            font: 'Bangers',
            rotation: -6,
            warp: 'arc',
          },
          {
            kind: 'balloon',
            balloon: 'caption',
            text: 'A sample comic. Open any page and change anything.',
            at: [0.5, 0.86],
            width: 0.7,
          },
        ],
      ],
    },
    {
      title: 'The tower',
      template: 'big-top-3',
      status: 'lettered',
      tints: ['#dfe8f2', '#f4efe2', '#f4efe2', '#f4efe2'],
      panels: [
        [
          {
            kind: 'balloon',
            balloon: 'narration',
            text: 'Night shift at the old relay tower. Nothing ever happens here.',
            at: [0.3, 0.2],
            width: 0.45,
          },
        ],
        [{ kind: 'balloon', balloon: 'thought', text: 'Coffee. Then sleep.', at: [0.5, 0.3] }],
        [
          {
            kind: 'sfx',
            text: 'BZZT',
            at: [0.5, 0.35],
            size: [0.7, 0.25],
            font: 'Bangers',
            rotation: 8,
            warp: 'shake',
          },
        ],
        [
          {
            kind: 'balloon',
            balloon: 'speech',
            text: 'Wait... who turned the receiver on?',
            at: [0.5, 0.25],
          },
        ],
      ],
    },
    {
      title: 'Static',
      template: 'grid-2x3',
      status: 'inked',
      panels: [
        [{ kind: 'balloon', balloon: 'electronic', text: '...is anyone there?', at: [0.5, 0.25] }],
        [
          {
            kind: 'balloon',
            balloon: 'speech',
            text: 'This is relay seven. Identify yourself.',
            at: [0.5, 0.25],
          },
        ],
        [
          {
            kind: 'balloon',
            balloon: 'electronic',
            text: 'We have been calling for so long.',
            at: [0.5, 0.25],
          },
        ],
        [
          {
            kind: 'balloon',
            balloon: 'whisper',
            text: 'That frequency was shut down in 1974...',
            at: [0.5, 0.25],
          },
        ],
        [{ kind: 'balloon', balloon: 'caption', text: 'The lights flicker.', at: [0.5, 0.15] }],
        [{ kind: 'balloon', balloon: 'electronic', text: 'Open the door.', at: [0.5, 0.25] }],
      ],
    },
  ],
  [
    {
      title: 'Knock knock',
      template: 'widescreen',
      status: 'draft',
      tints: ['#2a2f3a', '#2a2f3a', '#2a2f3a', '#3b1d1d'],
      panels: [
        [{ kind: 'sfx', text: 'KNOCK', at: [0.3, 0.5], size: [0.3, 0.55], font: 'Creepster', rotation: -4 }],
        [{ kind: 'sfx', text: 'KNOCK', at: [0.7, 0.5], size: [0.3, 0.55], font: 'Creepster', rotation: 5 }],
        [{ kind: 'balloon', balloon: 'thought', text: 'Nobody climbs up here at night.', at: [0.5, 0.45] }],
        [{ kind: 'sfx', text: 'SKREEE', at: [0.5, 0.5], size: [0.75, 0.6], font: 'Nosifer', warp: 'wave' }],
      ],
    },
    {
      title: 'Run',
      template: 'action-diagonals',
      status: 'idea',
      panels: [
        [{ kind: 'balloon', balloon: 'shout', text: 'GET AWAY FROM ME!', at: [0.5, 0.35] }],
        [{ kind: 'burst', at: [0.5, 0.5], size: [0.5, 0.6], from: '#ffffff', to: '#ffd23a' }],
        [
          {
            kind: 'sfx',
            text: 'CRASH',
            at: [0.5, 0.5],
            size: [0.7, 0.4],
            font: 'Bangers',
            rotation: -10,
            warp: 'bulge',
          },
        ],
        [{ kind: 'balloon', balloon: 'speech', text: 'The stairs! Go!', at: [0.5, 0.3] }],
      ],
    },
    {
      title: 'Dawn',
      template: 'splash-strip',
      status: 'idea',
      tints: ['#f6d9b8', '#fbf6ec', '#fbf6ec'],
      panels: [
        [
          {
            kind: 'balloon',
            balloon: 'narration',
            text: 'By morning the tower was silent again.',
            at: [0.5, 0.15],
            width: 0.6,
          },
        ],
        [{ kind: 'balloon', balloon: 'electronic', text: '...thank you.', at: [0.5, 0.35] }],
        [{ kind: 'balloon', balloon: 'caption', text: 'THE END?', at: [0.5, 0.5] }],
      ],
    },
  ],
];

const CHAPTERS = [
  { title: 'Chapter 1: The Signal', synopsis: 'A night operator hears a voice on a dead frequency.' },
  { title: 'Chapter 2: The Visitor', synopsis: 'Something answers the call and climbs the tower.' },
];

function place(box: Rect, at: [number, number], size: [number, number]): Rect {
  const width = box.width * size[0];
  const height = box.height * size[1];
  return {
    x: box.x + box.width * at[0] - width / 2,
    y: box.y + box.height * at[1] - height / 2,
    width,
    height,
  };
}

function buildItem(item: Item, box: Rect): Element {
  switch (item.kind) {
    case 'balloon': {
      const width = box.width * (item.width ?? 0.5);
      const height = Math.min(box.height * 0.25, width / 1.6);
      const b = createBalloonElement(
        place(box, item.at, [width / box.width, height / box.height]),
        item.text,
        item.balloon,
      );
      // Point tails into the panel, toward its lower middle.
      for (const t of b.tails)
        t.tip = { x: box.x + box.width * 0.5, y: Math.min(box.y + box.height * 0.85, b.y + b.height + 12) };
      return b;
    }
    case 'sfx':
      return createSfxElement(place(box, item.at, item.size), item.text, {
        fontFamily: item.font,
        rotation: item.rotation ?? 0,
        warp: { kind: item.warp ?? 'none', amount: 0.5 },
        stretch: true,
        ...(item.font === 'Nosifer' || item.font === 'Creepster'
          ? {
              fill: {
                type: 'linear',
                stops: [
                  { offset: 0, color: '#f2f2f2' },
                  { offset: 1, color: '#b3121f' },
                ],
                angle: 90,
              },
            }
          : {}),
      });
    case 'burst':
      return createShapeElement(place(box, item.at, item.size), 'star', {
        name: 'Burst',
        burst: { points: 18, innerRadius: 0.62, jitter: 0.35 },
        fill: { type: 'gradient', from: item.from, to: item.to, angle: 90 },
        stroke: { color: '#17161c', width: 0.6, dash: [] },
      });
    case 'title': {
      const t = createTextElement(place(box, item.at, item.size), item.text);
      t.style = { ...t.style, fontFamily: 'Bangers', fontSize: 44, color: '#ffffff', align: 'center' };
      return t;
    }
  }
}

/**
 * A small two-chapter comic that shows off layouts, balloons, SFX and shapes.
 * Built with the same commands people and agents use, then history is dropped.
 */
export function createSampleComic(name = 'Sample comic: The Last Signal'): Project {
  const store = new DocumentStore(
    createProject({ name, settings: defaultSettings(), chapters: 1, pagesPerChapter: 3 }),
  );
  const firstChapter = store.project.chapters[0]!;
  store.run(renameChapter, { chapterId: firstChapter.id, title: CHAPTERS[0]!.title });
  store.run(setChapterSynopsis, { chapterId: firstChapter.id, synopsis: CHAPTERS[0]!.synopsis });
  const { chapterId } = store.run(addChapter, { title: CHAPTERS[1]!.title, withPage: false });
  store.run(addPage, { chapterId, count: 3 });
  store.run(setChapterSynopsis, { chapterId, synopsis: CHAPTERS[1]!.synopsis });

  const templates = new Map(builtinTemplates().map((t) => [t.id.replace('tpl_builtin-', ''), t]));
  const pageIds: PageId[] = orderedPageIds(store.project);
  const specs = PAGES.flat();
  specs.forEach((spec, i) => {
    const pageId = pageIds[i]!;
    const template = templates.get(spec.template);
    if (!template) throw new Error(`Unknown template ${spec.template}`);
    store.run(applyLayoutTemplate, { pageIds: [pageId], layout: template.layout, name: template.name });
    store.run(setPageTitle, { pageId, title: spec.title });
    store.run(setPageStatus, { pageIds: [pageId], status: spec.status });

    const project = store.project;
    const page = project.pages[pageId]!;
    const live = liveArea(project.settings);
    const order = panelReadingOrder(page.layout, live, project.settings.readingDirection);
    const shapes = new Map(computePanels(page.layout, project.settings).map((s) => [s.id, s]));
    const elements: Element[] = [];
    order.forEach((panelId, p) => {
      const tint = spec.tints?.[p];
      if (tint)
        store.run(updatePanels, {
          pageId,
          panelIds: [panelId],
          patch: { fill: { type: 'color', color: tint } },
        });
      const shape = shapes.get(panelId);
      if (!shape) return;
      const box = boundingBox(shape.polygon);
      for (const item of spec.panels[p] ?? []) elements.push(buildItem(item, box));
    });
    if (elements.length) store.run(addElements, { pageId, elements });
  });
  return store.project;
}
