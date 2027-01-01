# Comic Book Panel Manager

Plan, lay out and letter comic pages in your browser. Cut a page into panels, drop in the art, add balloons and sound effects, and export for print or the web. AI agents can do all of it too, in the same comic, while you watch.

![The editor with a comic page: a radio tower at night above three smaller panels, with balloons and a sound effect](docs/images/editor.png)

No account and no server: your comics stay on your computer.

**[Try it in your browser](https://drbondyalejuez.github.io/comicBookPagesAssistant/)**, with nothing to install. Use Chrome or Edge. What you make is kept only in that browser: use **File → Save a copy as .cbpm…** to keep a comic.

## What it does

- **Panels that stay tidy.** Split panels or draw divider lines, straight or slanted. Gutters stay even, and neighbours adapt when you drag one. 20 layout templates, plus your own.
- **Whole comics, not only pages.** Chapters, page statuses, notes, tags, a storyboard, facing pages and a reader view.
- **Art in place.** Drop images on panels and reframe them at any time, or let a character break out of the frame.
- **An image editor that keeps the original.** Turn a background transparent, keep a single color in a gray scene, add halftones, and compare before and after.
- **Real lettering.** Eight kinds of balloon with tails, text styles, warped and outlined sound effects, 44 fonts (24 of them for horror) and your own, vertical text, and balloons that stay inside their panel.
- **Print and web export.** PNG, JPG, WebP, PDF with bleed and crop marks, CBZ, and `.cbpm` files with everything in them.
- **Safe to experiment.** Undo for every change, saved versions, automatic saving and recovery after a crash.
- **Works offline**, with the keyboard alone, in English and Spanish, right to left for manga.

![Splitting a page into panels, then dragging the space between them](docs/images/splitting.png)

## Quick start

You need [Node.js](https://nodejs.org) 20.19 or newer (22.12 or newer to run the tests).

```sh
git clone https://github.com/DRBondyaleJuez/comicBookPagesAssistant.git
cd comicBookPagesAssistant
npm install
npm run dev
```

Comics are stored in your browser for the address you open, so keep using the same one. Open the address it prints and press **Sample comic** for a tour. The [user guide](docs/user-guide.md) covers the rest.

## Work with an AI agent

Agents use the same features as the interface, as single undo steps you can see and take back.

- **[MCP server](tools/mcp-server/README.md)**: connects agents such as Claude Code to the open app, or to a `.cbpm` file.
- **[Automation guide](docs/agent/README.md)**: the API behind it, which also works from the console in the editor (Ctrl+`).
- **[Command line tool](tools/cli/README.md)**: inspects and edits `.cbpm` files in scripts.
- **[Assistant](tools/mcp-server/README.md#the-apps-own-assistant)**: an optional chat panel in the app that uses your own Claude API account.

## Browsers

|                                        | Chrome, Edge                   | Firefox                  | Safari                   |
| -------------------------------------- | ------------------------------ | ------------------------ | ------------------------ |
| Tested                                 | Yes                            | Not yet                  | Not yet                  |
| Editing, saving in the browser         | Yes                            | Expected                 | Expected                 |
| Exporting                              | Into a folder or as a download | As a download            | As a download, no WebP   |
| Writing a `.cbpm` copy on every save   | Yes                            | No: save copies yourself | No: save copies yourself |
| Opening `.cbpm` files from the desktop | When installed as an app       | No                       | No                       |
| Picking a color anywhere on screen     | Yes                            | No                       | No                       |

Folder access and opening files from the desktop need features only Chromium browsers have. It is made for a computer with a mouse or a pen; phones are too small.

## Development

[CLAUDE.md](CLAUDE.md) explains how the code is organized, [ROADMAP.md](ROADMAP.md) what was built and why, and [docs/releasing.md](docs/releasing.md) how to make a new version.

| Script                            | What it does                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`                     | Start the dev server. Add `?gallery` to the address to see the UI components |
| `npm run build`                   | Build the static site into `dist/`                                           |
| `npm run build:tools`             | Build the command line tool and the MCP server                               |
| `npm run check`                   | Type-check TypeScript and Svelte                                             |
| `npm run lint` / `npm run format` | ESLint / Prettier                                                            |
| `npm test`                        | Unit tests                                                                   |
| `npm run e2e`                     | Browser tests                                                                |
| `npm run visual`                  | Compare rendered pages with the saved pictures                               |
| `npm run e2e:dist`                | Build the site for a subfolder and test it, offline too                      |
| `npm run perf`                    | Measure a 300-page comic ([results](docs/perf.md))                           |
| `npm run docs:api`                | Write the API reference in `docs/agent`                                      |
| `npm run docs:images`             | Take the pictures in `docs/images` again                                     |

## License

[GPL-3.0](LICENSE). You can use, change and share it; if you share a changed version, share its source under the same license. The comics you make are yours.
