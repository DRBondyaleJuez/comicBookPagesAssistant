/** The MCP tools: thin wrappers over the automation API, with names agents expect. */
import { METHODS, METHOD_NAMES, describeMethod, type JsonSchema, type MethodName } from '@core/api';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; openWorldHint: false };
}

/** Tool name → API method. The order is the order agents see. */
export const METHOD_TOOLS = {
  list_projects: 'listProjects',
  get_project_outline: 'getProject',
  get_page: 'getPage',
  describe_layout: 'describeLayout',
  find_elements: 'findElements',
  get_selection: 'getSelection',
  get_settings: 'getSettings',
  update_settings: 'updateSettings',
  create_chapter: 'addChapter',
  create_pages: 'addPages',
  delete_pages: 'removePages',
  list_layout_templates: 'listTemplates',
  get_page_spec: 'getPageSpec',
  apply_page_spec: 'applyPageSpec',
  apply_layout_template: 'applyTemplate',
  split_panel: 'splitPanel',
  add_divider: 'addDivider',
  move_node: 'moveNode',
  move_divider: 'moveDivider',
  merge_panels: 'mergePanels',
  remove_dividers: 'removeDividers',
  set_gutter: 'setGutter',
  update_panels: 'updatePanels',
  list_images: 'listAssets',
  get_image_details: 'getAsset',
  import_image: 'addAsset',
  set_panel_image: 'setPanelImage',
  adjust_image: 'setImageFill',
  list_image_adjustments: 'listAdjustments',
  add_image_adjustment: 'addAdjustment',
  remove_image_adjustments: 'removeAdjustments',
  set_fill: 'setFill',
  add_text: 'addText',
  add_balloon: 'addBalloon',
  add_sfx: 'addSfx',
  add_shape: 'addShape',
  place_floating_image: 'addImage',
  update_element: 'updateElement',
  delete_elements: 'removeElements',
  group_elements: 'groupElements',
  ungroup_elements: 'ungroupElements',
  set_page_notes: 'setPageNotes',
  set_page_tags: 'setPageTags',
  describe_command: 'describeCommand',
  run_command: 'runCommand',
  undo: 'undo',
  redo: 'redo',
  render_page_preview: 'renderPagePreview',
} as const satisfies Record<string, MethodName>;

export type MethodTool = keyof typeof METHOD_TOOLS;

const TOOL_OF = new Map<string, string>(Object.entries(METHOD_TOOLS).map(([tool, method]) => [method, tool]));
// These have their own tools below.
TOOL_OF.set('openProject', 'open_project')
  .set('createProject', 'create_project')
  .set('exportPages', 'export');

const NAMES = new RegExp(`\\b(${METHOD_NAMES.filter((n) => n !== TOOL_OF.get(n)).join('|')})\\b`, 'g');

/** Text written for the API, with its methods called by their tool names. */
export const forTools = (text: string) => text.replace(NAMES, (name) => TOOL_OF.get(name) ?? name);

/** The API method for a step in run_batch, which may use either name. */
export const methodOf = (name: string): string =>
  Object.hasOwn(METHOD_TOOLS, name) ? METHOD_TOOLS[name as MethodTool] : name;

function clean(schema: JsonSchema): JsonSchema {
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        k === 'description' && typeof v === 'string' ? forTools(v) : walk(v),
      ]),
    );
  };
  const { $schema: _, ...rest } = walk(schema) as JsonSchema;
  return rest;
}

const DESTRUCTIVE = new Set<MethodName>(['removePages', 'removeElements', 'runCommand']);

function methodTool(name: MethodTool): ToolDefinition {
  const method: MethodName = METHOD_TOOLS[name];
  const { summary, returns, kind, input } = describeMethod(method);
  const readOnly = kind === 'query' || method === 'listProjects' || method === 'renderPagePreview';
  const schema = clean(input);
  if (method === 'undo') {
    // Agents undo their own work; a person's steps are the person's.
    delete (schema.properties as JsonSchema).onlyMine;
    return {
      name,
      description: 'Undoes your own last steps. It stops at a step the person made.',
      inputSchema: schema,
      annotations: { readOnlyHint: false, openWorldHint: false },
    };
  }
  return {
    name,
    description:
      method === 'renderPagePreview'
        ? 'Draws a page exactly as it exports and returns the picture, so you can check your work. Needs the app (live mode).'
        : forTools(`${summary} Returns: ${returns}`),
    inputSchema: schema,
    annotations: {
      readOnlyHint: readOnly,
      ...(readOnly ? {} : { destructiveHint: DESTRUCTIVE.has(method) }),
      openWorldHint: false,
    },
  };
}

const text = (description: string) => ({ type: 'string', description });
const object = (properties: JsonSchema, required: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const change = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

/** Tools that do more than call one method. */
export const SERVER_TOOLS = {
  connect_app: {
    description:
      'Connects to the comic app open in the person’s browser, so changes show live. Ask them to press “Connect AI agent” in the app and tell you the code it shows.',
    inputSchema: object({ code: text('The code shown in the app, such as K7QM-3XPD.') }, ['code']),
    annotations: change,
  },
  connection_status: {
    description: 'Whether the app is connected or a file is open, and which comic you are working on.',
    inputSchema: object({}),
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  open_project: {
    description:
      'Opens a comic: with a path, a .cbpm file on this computer (every change is saved to it, after a backup copy); with a projectId from list_projects, a comic in the connected app.',
    inputSchema: object({
      path: text('Path of a .cbpm file.'),
      projectId: text('Id of a comic in the app (prj_…).'),
    }),
    annotations: change,
  },
  create_project: {
    description:
      'Creates a comic and opens it: in the connected app, or as a .cbpm file when a path is given.',
    inputSchema: (() => {
      const input = clean(describeMethod('createProject').input);
      const { open: _, settings: __, ...properties } = input.properties as JsonSchema;
      return object({ path: text('Where to create a .cbpm file instead.'), ...properties }, ['name']);
    })(),
    annotations: change,
  },
  run_batch: {
    description:
      'Runs several changes as one undo step: all of them, or none if one fails. Faster than one call each. A step’s result can be named with "as" and used in later inputs as "$name.path", for example "$page.pages.0.panelIds.1".',
    inputSchema: object(
      {
        steps: {
          type: 'array',
          minItems: 1,
          items: object(
            {
              method: text('The name of a tool that changes the comic, such as add_balloon.'),
              input: { type: 'object', description: 'That tool’s input.' },
              as: text('A name for this step’s result.'),
            },
            ['method'],
          ),
        },
        label: text('What to call the undo step.'),
      },
      ['steps'],
    ),
    annotations: change,
  },
  export: {
    description:
      'Exports pages as PNG, JPG, WebP, a print PDF or a CBZ into a folder on this computer. Needs the app (live mode).',
    inputSchema: object(
      {
        folder: text('The folder to write into; it is created if needed.'),
        format: { enum: ['png', 'jpeg', 'webp', 'pdf', 'cbz'], default: 'png' },
        pageIds: { type: 'array', items: { type: 'string' }, description: 'Default: the whole comic.' },
        chapterIds: { type: 'array', items: { type: 'string' } },
        settings: (clean(describeMethod('exportPages').input).properties as JsonSchema).settings,
        overwrite: { type: 'boolean', default: false, description: 'Replace files that already exist.' },
      },
      ['folder'],
    ),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
} satisfies Record<string, Omit<ToolDefinition, 'name'>>;

export type ServerTool = keyof typeof SERVER_TOOLS;

export function toolList(): ToolDefinition[] {
  return [
    ...Object.entries(SERVER_TOOLS).map(([name, t]) => ({ name, ...t })),
    ...(Object.keys(METHOD_TOOLS) as MethodTool[]).map(methodTool),
  ];
}

/** Where a method's input holds images (see imageSlots). */
export function imagePaths(method: string): readonly string[] {
  if (!Object.hasOwn(METHODS, method)) return [];
  const m = METHODS[method as MethodName];
  return m.kind === 'action' ? ((m as { images?: readonly string[] }).images ?? []) : [];
}
