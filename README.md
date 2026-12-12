# Comic Book Panel Manager

A browser tool to plan, lay out and letter comic book pages. Organize a comic into projects, chapters and pages (like slides and sections in PowerPoint), divide pages into panels with linked gutters, drop in art, add balloons and text, and export to PNG, JPG, PDF or a native project file. AI agents can drive the same features through an automation API and an MCP server.

Status: early development. See [ROADMAP.md](ROADMAP.md) for the plan.

## Run it

Requires Node.js 20.19 or newer.

```sh
npm install
npm run dev
```

Then open the URL Vite prints. Add `?gallery` to see the UI component gallery.

## Automation

Scripts and AI agents can do what the interface does: open the automation console in the editor (Ctrl+`) or use `window.cbpm`. See the [automation guide](docs/agent/README.md). The [command line tool](tools/cli/README.md) edits `.cbpm` files without the app. The [MCP server](tools/mcp-server/README.md) lets agents such as Claude Code work in the open app while you watch (press **Connect AI agent**), or on a file. It also runs the app's optional [assistant](tools/mcp-server/README.md#the-apps-own-assistant), a chat panel that uses your own Claude API account.

## Scripts

| Script                            | What it does                         |
| --------------------------------- | ------------------------------------ |
| `npm run dev`                     | Start the dev server with hot reload |
| `npm run build`                   | Build the static site into `dist/`   |
| `npm run build:tools`             | Build the command line tool          |
| `npm run check`                   | Type-check TypeScript and Svelte     |
| `npm run lint` / `npm run format` | ESLint / Prettier                    |
| `npm test`                        | Unit tests (Vitest)                  |
| `npm run e2e`                     | End-to-end tests (Playwright)        |
