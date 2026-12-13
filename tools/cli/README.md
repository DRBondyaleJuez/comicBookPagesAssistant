# Command line tool

Inspects, checks and edits `.cbpm` comics without opening the app, using the same core and the same [API methods](../../docs/agent/REFERENCE.md).

```sh
npm run build:tools
node tools/cli/dist/index.js help
```

`tools/cli/dist/index.js` is one file that runs anywhere Node.js 20 does. The examples below call it `comic`; run `npm link` to have it under that name.

```sh
comic new night-shift.cbpm --preset us-comic --chapters 3 --pages 22
comic info night-shift.cbpm
comic validate night-shift.cbpm
comic add-asset night-shift.cbpm city.png harbour.jpg --in-place
comic templates
comic query night-shift.cbpm describeLayout '{"pageId":"pg_…"}'
comic apply night-shift.cbpm ops.json -o night-shift-2.cbpm
```

`apply` runs a list of API actions as one change: if one fails, nothing is written. Image paths are relative to the list. A step's result can be named with `as` and used in later steps:

```json
[
  { "method": "addPages", "input": { "template": "grid-2x2" }, "as": "page" },
  {
    "method": "setPanelImage",
    "input": { "panelId": "$page.pages.0.panelIds.0", "image": "art/harbour.jpg" }
  },
  {
    "method": "addBalloon",
    "input": { "panelId": "$page.pages.0.panelIds.1", "speaker": "ANA", "text": "You came back." }
  }
]
```

By default a changed comic is written to `<name>-edited.cbpm`. Use `-o` to choose the file or `--in-place` to change the original; an existing file is only replaced with `--force`. `--json` prints machine-readable results. The exit code is 0 when all went well, 1 when something failed or a file has problems, and 2 when the command was wrong.

## Limits

- It can't draw pages, so there is no export or preview. Use the app, or the [MCP server](../mcp-server/README.md)'s live mode.
- Text is measured with average letter widths instead of the real fonts, so balloons can come out slightly larger than the app would make them.
- SVG images must be saved as PNG first.
