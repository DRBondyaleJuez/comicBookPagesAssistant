import { newId, type AssetId } from './ids';
import { DEFAULT_PRESET_ID, getPreset, settingsFromPreset } from './presets';
import {
  CURRENT_SCHEMA_VERSION,
  type Chapter,
  type ImageFill,
  type LayoutGraph,
  type Page,
  type Panel,
  type Project,
  type ProjectSettings,
  type Stroke,
  type TextStyle,
  type TextStyleDef,
  type WordLimits,
} from './schema';
import { liveArea } from './selectors';

/** Pleasant, distinguishable chapter colors, used in rotation. */
export const CHAPTER_COLORS = [
  '#ff6a45',
  '#f2c14e',
  '#5fd39a',
  '#7ab8ff',
  '#b48cff',
  '#ff7eb6',
  '#4fd1c5',
  '#c9a27e',
] as const;

/** Default word-count warnings: per balloon and per page. */
export const DEFAULT_WORD_LIMITS: WordLimits = { balloon: 25, page: 210 };

export const DEFAULT_PANEL_BORDER: Stroke = { color: '#17161c', width: 0.5, dash: [] };

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: 'Comic Neue',
  fontSize: 9,
  fontWeight: 700,
  italic: false,
  allCaps: true,
  color: '#17161c',
  align: 'center',
  verticalAlign: 'middle',
  lineHeight: 1.15,
  letterSpacing: 0,
  orientation: 'horizontal',
  outline: { color: '#ffffff', width: 0 },
  shadow: null,
};

/** A deep copy of a text style (outline and shadow are objects). */
export function cloneTextStyle(style: TextStyle): TextStyle {
  return { ...style, outline: { ...style.outline }, shadow: style.shadow ? { ...style.shadow } : null };
}

/** Text styles every new project starts with. Fixed ids so migrations and tests agree. */
export function defaultTextStyles(): TextStyleDef[] {
  const base = cloneTextStyle(DEFAULT_TEXT_STYLE);
  return [
    { id: 'tst_dialogue', name: 'Dialogue', style: base },
    {
      id: 'tst_caption',
      name: 'Caption',
      style: { ...cloneTextStyle(base), fontWeight: 400, allCaps: false, italic: true, align: 'left' },
    },
    {
      id: 'tst_sfx',
      name: 'SFX',
      style: {
        ...cloneTextStyle(base),
        fontFamily: 'Bangers',
        fontSize: 36,
        fontWeight: 400,
        color: '#ff6a45',
        letterSpacing: 0.04,
        outline: { color: '#17161c', width: 0.8 },
        shadow: { color: '#17161c', opacity: 1, blur: 0, offsetX: 0.8, offsetY: 0.8 },
      },
    },
  ];
}

const now = () => new Date().toISOString();

export function defaultSettings(): ProjectSettings {
  const preset = getPreset(DEFAULT_PRESET_ID);
  if (!preset) throw new Error('Default preset missing');
  return settingsFromPreset(preset);
}

/** An image fill centred in its frame at "cover" size. */
export function createImageFill(assetId: AssetId, overrides: Partial<ImageFill> = {}): ImageFill {
  return {
    assetId,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    rotation: 0,
    flipX: false,
    flipY: false,
    opacity: 1,
    blendMode: 'normal',
    adjustments: [],
    ...overrides,
  };
}

export function createPanel(seed: { x: number; y: number }, overrides: Partial<Panel> = {}): Panel {
  return {
    id: newId('panel'),
    seed,
    fill: { type: 'none' },
    border: { ...DEFAULT_PANEL_BORDER },
    borderEffect: { rough: 0, double: false },
    cornerRadius: 0,
    shadow: null,
    extent: { top: 'live', right: 'live', bottom: 'live', left: 'live' },
    notes: '',
    ...overrides,
  };
}

/** A layout with no dividers: the whole live area is a single panel. */
export function createLayout(settings: ProjectSettings): LayoutGraph {
  const live = liveArea(settings);
  return {
    gutter: settings.defaultGutter,
    nodes: [],
    edges: [],
    panels: [createPanel({ x: live.x + live.width / 2, y: live.y + live.height / 2 })],
  };
}

export function createPage(settings: ProjectSettings, overrides: Partial<Page> = {}): Page {
  return {
    id: newId('page'),
    title: '',
    notes: '',
    tags: { characters: [], locations: [], events: [] },
    status: 'idea',
    background: { type: 'color', color: '#ffffff' },
    layout: createLayout(settings),
    elements: [],
    guides: { vertical: [], horizontal: [] },
    readingOrder: { panels: [], lettering: [] },
    ...overrides,
  };
}

export function createChapter(title: string, index = 0, overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: newId('chapter'),
    title,
    color: CHAPTER_COLORS[index % CHAPTER_COLORS.length] ?? CHAPTER_COLORS[0],
    collapsed: false,
    synopsis: '',
    pageIds: [],
    ...overrides,
  };
}

export interface CreateProjectOptions {
  name: string;
  settings?: ProjectSettings;
  chapters?: number;
  pagesPerChapter?: number;
}

export function createProject({
  name,
  settings = defaultSettings(),
  chapters = 1,
  pagesPerChapter = 1,
}: CreateProjectOptions): Project {
  const timestamp = now();
  const project: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: newId('project'),
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    settings,
    chapters: [],
    pages: {},
    assets: {},
    fonts: [],
    textStyles: defaultTextStyles(),
    gradients: [],
    balloonStyles: {},
    containmentDefaults: {},
    wordLimits: { ...DEFAULT_WORD_LIMITS },
    exportPresets: [],
    templates: [],
    guides: { vertical: [], horizontal: [] },
  };
  for (let c = 0; c < Math.max(1, chapters); c++) {
    const chapter = createChapter(`Chapter ${c + 1}`, c);
    for (let p = 0; p < pagesPerChapter; p++) {
      const page = createPage(settings);
      project.pages[page.id] = page;
      chapter.pageIds.push(page.id);
    }
    project.chapters.push(chapter);
  }
  return project;
}
