# Automation guide

Comic Book Panel Manager can be driven by scripts and AI agents with the same power as its interface. Everything goes through one API:

- **In the app**: `window.cbpm` in the browser's developer tools, or the automation console (Ctrl+`, or Help → Automation console), where it is called `api`.
- **From a terminal**: the command line tool in [tools/cli](../../tools/cli/README.md) works on `.cbpm` files.
- **From an AI agent**: the MCP server in [tools/mcp-server](../../tools/mcp-server/README.md) offers it as tools.

The full list of methods is in [REFERENCE.md](REFERENCE.md). [api.schema.json](api.schema.json) and [document.schema.json](document.schema.json) hold the JSON Schemas of every input and of the document itself.

## Connect an agent

The MCP server is the quickest way. In this project's folder, build it once and add it to your agent, here Claude Code:

```sh
npm install
npm run build:tools
claude mcp add comic-panels -- node tools/mcp-server/dist/index.js
```

Then open the app, press **Connect AI agent** and give the agent the code it shows. Without the app, ask it to open a `.cbpm` file instead. [The server's README](../../tools/mcp-server/README.md) has the other clients, the options and how the connection is protected.

The MCP tools are the methods below with their names in snake_case. The server also gives agents this guide and the reference, as the resources `comic://guide` and `comic://reference`.

## How a comic is built

**Project → chapters → pages.** Pages belong to a chapter and are numbered through the whole comic. A page has a title, notes in Markdown, tags (characters, locations, events) and a status.

**Units are millimetres.** Positions are measured from the top-left corner of the trim (the page after cutting): x to the right, y down. Negative values are in the bleed, the strip outside the trim that is cut off. Font sizes are points. Angles are degrees, clockwise.

**The live area** is the page minus its padding. Panels live in it. `getSettings` and `describeLayout` both return it.

**Panels are not boxes.** A page's layout is a set of dividers that cut the live area; the panels are the regions between them. So you don't place a panel, you split one, move a divider, or merge two. Neighbours always adapt, and the gutter (the space between panels) stays even. Dividers can be slanted, so a panel's shape is a polygon, not a rectangle.

**Elements** lie over the panels: balloons, text, sound effects, shapes, floating images, effects and groups. A shape with `actsAsPanel` is an image frame on top of the layout, for insets.

**Containment** says how a balloon relates to the panel under it:

| Value     | Meaning                                                 |
| --------- | ------------------------------------------------------- |
| `float`   | Sits above the panels and may cross gutters             |
| `contain` | Kept inside its panel, and moves when the panel changes |
| `clip`    | Belongs to the panel and is cut off by its edge         |

**Reading order** follows the project's reading direction (left to right, or right to left for manga). `describeLayout` lists panels and their lettering in the order they are read.

**Ids** are stable strings with a prefix: `chp_` chapter, `pg_` page, `pnl_` panel, `nd_` node, `ed_` divider, `el_` element, `ast_` image. Applying a template makes new panels with new ids; splitting keeps the original panel's id on one of the parts. Methods return the ids you need next.

## Calling methods

Every method takes one object and returns a promise:

```js
const project = await api.getProject();
const page = project.chapters[0].pages[0];
await api.setPageNotes({ pageId: page.id, title: 'Arrival', notes: 'The ferry docks at dusk.' });
```

Each call that changes the comic is one undo step, shown in the history with its source. `api.help()` lists the methods and `api.help('splitPanel')` describes one.

When a call fails, nothing changes and the error says what to do:

```json
{
  "code": "not-found",
  "message": "Panel pnl_x does not exist",
  "hint": "Ids change when a layout is replaced; call describeLayout or getPage again."
}
```

## Recipes

### Lay out a page from scratch

Split the single panel of an empty page into a wide one on top and three below:

```js
const { pages } = await api.addPages({ count: 1 });
const { panels } = await api.splitPanel({
  panelId: pages[0].panelIds[0],
  direction: 'horizontal',
  ratio: 0.4,
});
await api.splitPanel({ panelId: panels[1].id, direction: 'vertical', ratios: [1, 1, 2] });
```

Or start from a template (`listTemplates` shows them all):

```js
const { pages } = await api.addPages({ count: 2, template: 'grid-2x3' });
```

### Make a whole page at once

A page spec describes a page by its rows, without ids or coordinates. `applyPageSpec` lays it out, letters it and stores what each panel should show, as one undo step:

```js
const { pages } = await api.addPages({ count: 1 });
await api.applyPageSpec({
  pageId: pages[0].pageId,
  spec: {
    rows: [
      {
        height: 2,
        panels: [
          {
            description: 'The harbour at night, rain. Ana small on the pier.',
            balloons: [{ kind: 'caption', text: 'Midnight.', position: 'top-left' }],
          },
        ],
      },
      {
        panels: [
          { width: 2, balloons: [{ speaker: 'ANA', text: 'You came back.' }] },
          { balloons: [{ kind: 'sfx', text: 'CLICK', position: 'bottom' }] },
        ],
      },
    ],
    bleedPanels: [1],
  },
});
```

- Heights and widths are ratios: a row of height 2 is twice as tall as one of height 1. In manga order the first panel of a row is the one on the right.
- Instead of `rows`, give a `template`, or `dividers` for slanted and other free layouts: lines of `[x, y]` points as shares of the live area, such as `{ points: [[0, 0.4], [1, 0.55]] }`. The contents then go in `panels`, in reading order. With `panels` alone the page keeps its layout.
- Descriptions are the panels' notes. The canvas shows them in empty panels, never in exports.
- What a panel's entry leaves out stays as the panel in that place had it: leave out `image` to keep the art, or give `null` to remove it.

A slanted page, with its contents by panel in reading order:

```js
const { pages } = await api.addPages({ count: 1 });
await api.applyPageSpec({
  pageId: pages[0].pageId,
  spec: {
    dividers: [
      {
        points: [
          [0, 0.35],
          [1, 0.5],
        ],
      },
      {
        points: [
          [0.5, 0.425],
          [0.4, 1],
        ],
      },
    ],
    panels: [
      { description: 'Leo runs along the roof.', balloons: [{ kind: 'sfx', text: 'TAP TAP' }] },
      { description: 'He looks back.', balloons: [{ speaker: 'LEO', text: 'Still there?' }] },
      { description: 'An empty roof.' },
    ],
  },
});
```

`getPageSpec` reads a page in the same form, so you can change it and apply it again. It leaves out styling and the exact places of balloons; for small corrections use the methods below.

### Write dialogue

Name the panel and the balloons are sized around their text and placed in reading order. `position` (`top-left`, `bottom`…) or exact `x` and `y` put one somewhere in particular, and `tailTarget` points the tail at the speaker:

```js
const { pages } = await api.addPages({ count: 1, template: 'grid-2x2' });
const [first, second] = pages[0].panelIds;
await api.addBalloon({ panelId: first, kind: 'caption', text: 'Midnight.' });
const line = await api.addBalloon({ panelId: second, speaker: 'ANA', text: 'You came back.' });
const { x, y, height } = line.element;
await api.updateElement({ elementId: line.elementId, tailTarget: { x: x + 4, y: y + height + 10 } });
await api.addSfx({ panelId: second, text: 'CLICK', position: 'bottom-right', height: 8 });
```

### Place and adjust art

An image can be one already in the library, a `data:` URL or a web address (the CLI and the MCP server also take file paths). It fills the frame until you say otherwise; offsets are shares of the frame:

```js
const { pages } = await api.addPages({ count: 1 });
const panelId = pages[0].panelIds[0];
const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
await api.setPanelImage({ panelId, image: pixel, scale: 1.3, offsetX: -0.1 });
await api.addAdjustment({ target: panelId, type: 'grayscale' });
```

### Make many changes at once

`batch` runs several changes as one undo step. If one fails, none is kept. A step's result can be named with `as` and used later as `"$name.path"`:

```js
await api.batch(
  [
    { method: 'addPages', input: { template: 'grid-2x2' }, as: 'page' },
    { method: 'addBalloon', input: { panelId: '$page.pages.0.panelIds.0', text: 'Ready?' } },
    { method: 'setPageNotes', input: { pageId: '$page.pages.0.pageId', notes: 'The heist starts.' } },
  ],
  'Add heist page',
);
```

### Check the result

`renderPagePreview` draws a page exactly as it exports. After changing a layout or adding lettering, look at it: text that is too long for its panel shows at once. It needs the app; files opened by the CLI can't be drawn.

### Everything else

Methods cover the common work. `runCommand` reaches every command the interface uses, and `describeCommand` lists them with their payloads:

```js
const { types } = await api.describeCommand();
const { payload } = await api.describeCommand({ type: 'page.setStatus' });
```

## Good habits

A page usually goes well in this order: read the project, write what each panel shows, lay it out with a page spec, look at a preview, then fix details one by one.

- Start with `getProject`, then `describeLayout` for the page you work on. `getPage` with `detail: "full"` is large; use it only for exact styles.
- Keep balloons short: about 25 words each and under 200 on a page. `describeLayout` and `findElements` return the words.
- Re-read the layout after you change it instead of guessing coordinates.
- Look at `renderPagePreview` before you say a page is finished. Check that balloons don't cover faces and that tails point at the right speaker.
- Change only what you were asked to. Somebody may be working on the next page, or on this one.
- Use `batch` for changes that belong together, so one undo takes them all back.
- Ask before replacing a layout that already has art: panels beyond the new count lose theirs.
- Put what a panel should show in its notes (`description` in a page spec, or `updatePanels`), so the artist and other agents can read it.
