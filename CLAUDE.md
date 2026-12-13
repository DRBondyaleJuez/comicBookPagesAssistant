# Comic Book Panel Manager

Browser app (Vite + Svelte 5 + TypeScript + Konva) for organizing and laying out comic book pages. People use the UI; AI agents use the automation API and MCP server. `ROADMAP.md` is the build plan: work through its subtasks in order and use each subtask's commit message.

## Architecture rules

- `src/core` is pure TypeScript: no DOM globals, no Svelte, no Konva, no imports from `@ui`, `@canvas` or `@services`. It must run in Node (CLI, MCP server). ESLint enforces this.
- Every change to the document goes through a command dispatched to the `DocumentStore` (`src/core/commands`). UI code never mutates the project object directly. This is what gives undo/redo, autosave and the agent API.
- Commands are plain, serializable `{ type, payload }` objects validated with Zod.
- Geometry is stored in millimetres. Convert to px/in only at the edges (`src/core/model/units.ts`).
- Core logic needs Vitest unit tests in `tests/unit`. User flows get Playwright tests in `tests/e2e`.
- Styling uses the design tokens in `src/ui/theme/tokens.css` (CSS custom properties). Don't hard-code colors, spacing or radii in components.
- Use the base components in `src/ui/components` before writing new controls.
- The automation API is the method registry in `src/core/api/methods`; the console, CLI, MCP server and assistant all use it, so add features there once. After changing it run `npm run docs:api` (a unit test compares `docs/agent`).
- Interface text is English in the code and translated on display: `tr('Delete {0}', n)` in markup, `tx(label)` for text that comes from scripts or the core. Add the Spanish for every new string to `src/ui/i18n/es.ts` (the type check and a unit test find missing ones).

## Layout

```
src/core      model (Zod schemas, factories, units, migrations) · commands · geometry · layout · api
src/canvas    Konva renderer and tools (Phase 2)
src/ui        theme, components, stores (Svelte adapters over the DocumentStore), editor shell, dev gallery
src/services  storage, assets, export (Phase 1+)
tools/        cli, mcp-server, shared (Node code for .cbpm files), api-docs
tests/        unit (Vitest) · e2e (Playwright) · visual (picture comparisons)
```

## Commands

- `npm run dev`: dev server. `?gallery` shows the component gallery.
- `npm run check`: svelte-check + TypeScript. `npm run lint`, `npm run format`.
- `npm run build:tools`: bundles the Node tools into `tools/*/dist` (tsup). Code they share is in `tools/shared`.
- `npm run visual`: compares rendered pages with `tests/visual/baselines` (Edge on Windows). After a change that is meant to look different, run `npm run visual:update` and look at the new pictures before committing them.
- `npm run docs:images`: takes the pictures in `docs/images` again (Playwright, `tests/docs`). Run it when the interface in them changes, and update `docs/user-guide.md` with the feature.
- `npm test`: unit tests. `npm run e2e`: Playwright (uses the installed Microsoft Edge locally; CI installs Chromium). Vite allows only one dev server per project, so stop any running `npm run dev` before `npm run e2e`.

Before committing: `npm run check && npm run lint && npm test && npm run e2e && npm run visual`. `.github/workflows/ci.yml` runs the same.
