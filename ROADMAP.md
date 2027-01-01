# Comic Book Panel Manager: Roadmap

A browser-based tool for planning, laying out and lettering comic book pages, organized into projects, chapters and pages (like slides and sections in PowerPoint). People use it through a visual interface; AI agents use it through a typed automation API and an MCP server. Both go through the same command engine.

This document is the build plan. Each **phase** ends in something you can use. Each **subtask** has:

- **What it does**: a short description
- **Prompt**: text you can paste into Claude Code (or another coding agent) to build that step
- **Commit**: the commit message to use when the step is done

**Status (December 2026):** Phases 0–5 are done (subtasks 0.1–5.4 ticked below) and the ★ MVP milestone is reached. Phase 6 is done (6.1–6.5). Phase 7 is done (7.1–7.5) and the ★ v1.0 milestone is reached. Phase 8 is done (8.1–8.8): command palette and shortcuts, spread view and reader mode, comic FX, history and snapshots, PWA, Spanish and accessibility, and gradient and transparency fills. Phase 9 is done (9.1–9.5): automation API and console, command line tool, MCP server with a live connection to the app, page specs, and an optional in-app assistant. Phase 10 is done (10.1–10.4): end-to-end and visual tests, performance and robustness, documentation, and versioned releases. The app is used locally; a test version is published on GitHub Pages from `main`. The document schema is at version 15.

---

## Contents

1. [Product vision](#1-product-vision)
2. [Tech stack and why](#2-tech-stack-and-why)
3. [Architecture](#3-architecture)
4. [How to use this roadmap](#4-how-to-use-this-roadmap)
5. [Phase overview](#5-phase-overview)
6. Phases
   - [Phase 0: Foundations](#phase-0-foundations)
   - [Phase 1: Projects, chapters, pages and persistence](#phase-1-projects-chapters-pages-and-persistence)
   - [Phase 2: Canvas engine](#phase-2-canvas-engine)
   - [Phase 3: Panel layout engine](#phase-3-panel-layout-engine)
   - [Phase 4: Images in panels](#phase-4-images-in-panels)
   - [Phase 5: Image editor](#phase-5-image-editor)
   - [Phase 6: Text, balloons and lettering](#phase-6-text-balloons-and-lettering)
   - [Phase 7: Export, import and weight metrics](#phase-7-export-import-and-weight-metrics)
   - [Phase 8: Bells and whistles](#phase-8-bells-and-whistles)
   - [Phase 9: AI agent interface](#phase-9-ai-agent-interface)
   - [Phase 10: Quality and release](#phase-10-quality-and-release)
7. [Requirement coverage](#7-requirement-coverage)
8. [Risks and open decisions](#8-risks-and-open-decisions)

---

## 1. Product vision

| Area | What the user gets |
|---|---|
| **Organization** | Projects contain chapters, chapters contain pages. A page sorter shows thumbnails with drag-and-drop and collapsible chapter groups. Each page has story notes and tags. |
| **Page format** | Width, height, units (mm, in, px), DPI, bleed, and a permanent top/bottom padding (plus optional side margins), set once per project and applied to every page. |
| **Panel layout** | Divide the page with **splits** (shape mode) or **lines and nodes** (line mode). Gutters stay constant: dragging a shared border resizes every panel that touches it, and nodes keep lines connected. |
| **Free shapes** | Rectangles, ellipses, polygons, bursts and freeform paths, placed above or below the panel layer. |
| **Images** | Drop an image into any panel, shape or the page background. It starts filling the shape (cover fit), then you can pan, scale and rotate it inside its frame. PNGs keep their transparency. |
| **Image editor** | Brightness, contrast, saturation, hue, colorize, color to transparent (chroma key), and selective color (keep one color and turn the rest grayscale), all non-destructive. |
| **Lettering** | Text boxes (font, size, weight, orientation, rotation), speech balloons, thought clouds, caption boxes and bursts. Each can be **contained** by the panel behind it or **float** on top. |
| **Grouping** | Group shapes, text and images, then move or transform them together. |
| **Persistence** | Autosave in the browser. Native `.cbpm` project files can be saved and reopened. |
| **Export** | Whole project, a chapter or one page, as `.cbpm`, PNG, JPG, PDF (or CBZ), into a folder you choose. |
| **Weight meter** | Live project size, a per-page breakdown, estimated export sizes, browser storage quota, and suggestions for making the project smaller. |
| **AI agents** | Every action is a command that a typed API, a scripting console and an MCP server can call, so an agent can lay out pages, place images and letter balloons. |

---

## 2. Tech stack and why

Your instinct of HTML, CSS and JavaScript in the browser is right. The choices below keep that, and add a few things that pay for themselves in a tool this size.

| Concern | Choice | Why |
|---|---|---|
| Language | **TypeScript** | The document model is large and nested. Types catch mistakes early and give an AI agent a precise contract to work against. Compiles to plain JavaScript. |
| Build / dev server | **Vite** | Starts instantly, has hot reload, and builds a static site that can be hosted anywhere or installed as a PWA. |
| UI framework | **Svelte 5** | The closest framework to plain HTML and CSS. It compiles away, so the bundle is small and fast. Used for the sorter, panels, inspector and dialogs. |
| Canvas / scene graph | **Konva.js** | Layers, groups, clipping with arbitrary shapes, a transformer with handles, hit detection, built-in filters, and high-DPI export via `toDataURL({ pixelRatio })`. |
| Geometry | Custom planar-graph module + **clipper2-js** (polygon offsetting) | Gutters are polygon insets. Splits and node-based dividers form a planar subdivision. Written as a pure, heavily tested module. |
| Validation / schema | **Zod** | One schema validates saved files and imported files, produces JSON Schema for AI agents, and generates TypeScript types. |
| Browser storage | **IndexedDB** via **Dexie** | Stores large binary images as Blobs. Works offline. Quota can be checked with `navigator.storage.estimate()`. |
| Disk access | **File System Access API**, with download fallback | Pick an export folder once and reuse it (Chrome and Edge). Firefox and Safari fall back to ZIP downloads. |
| Packaging | **JSZip** (`.cbpm`, `.cbz`), **pdf-lib** (PDF) | Pure JavaScript, run in Web Workers. |
| Image processing | WebGL fragment shaders, with a Canvas 2D fallback in a Worker | Fast real-time preview of adjustments, chroma key and selective color. |
| Fonts | Self-hosted open-license comic fonts via **@fontsource** (Bangers, Comic Neue, Patrick Hand, Luckiest Guy, Kalam), plus user-uploaded TTF/OTF | Works offline. Exports look the same as the editor. |
| Icons | **Lucide** | Clean, consistent and tree-shakeable. |
| Tests | **Vitest** (unit), **Playwright** (end-to-end and visual regression) | The geometry and command engine need strong unit tests. Rendering needs screenshot tests. |
| AI bridge | **Node.js** + **@modelcontextprotocol/sdk** + WebSocket | An MCP server that any MCP-capable agent can use, working either against the live app or headless against `.cbpm` files. |

> **No backend is required.** The app is a static site and all data stays on your machine. The only server is the optional local Node bridge for AI agents (Phase 9).

---

## 3. Architecture

### 3.1 Layers

```
┌──────────────────────────────────────────────────────────────────┐
│ UI (Svelte)  home · sorter · canvas host · inspector · dialogs   │
├──────────────────────────────────────────────────────────────────┤
│ Canvas renderer (Konva)  draws the document, sends user gestures │
├──────────────────────────────────────────────────────────────────┤
│ Command engine  every change is a Command: undo/redo, events     │◄── Automation API (window.cbpm)
├──────────────────────────────────────────────────────────────────┤     ▲
│ Core (pure TS, no DOM)  model · Zod schemas · geometry · layout  │     │  WebSocket bridge
├──────────────────────────────────────────────────────────────────┤     │
│ Services  storage (Dexie) · assets · render/export workers       │   MCP server (Node) ◄── AI agent
└──────────────────────────────────────────────────────────────────┘
```

**Golden rule:** the UI never changes the document directly. It dispatches commands. That makes undo/redo, autosave, collaboration with an AI agent, and scripting all work the same way.

### 3.2 Folder structure (target)

```
src/
  core/            # pure TypeScript: no DOM, runs in Node too
    model/         # types + Zod schemas + migrations
    geometry/      # vectors, polygons, planar graph, insets
    layout/        # panel layout engine (splits, nodes, faces)
    commands/      # command definitions + history
    api/           # automation facade (used by UI, console, MCP)
  canvas/          # Konva renderer, tools, interaction
  ui/              # Svelte components, stores, theme
  services/        # storage, assets, export, fonts, workers
  workers/         # render / export / image-filter workers
tools/
  mcp-server/      # Node MCP server + WebSocket bridge
  cli/             # headless CLI over core
tests/
  unit/  e2e/  visual/
```

### 3.3 Document model (sketch)

```ts
Project {
  id, name, createdAt, updatedAt, schemaVersion,
  settings: {
    unit: 'mm' | 'in' | 'px', dpi, width, height,
    bleed, padding: { top, bottom, left, right },   // permanent padding / live area
    defaultGutter, readingDirection: 'ltr' | 'rtl',
  },
  chapters: Chapter[]         // ordered
  assets:   AssetRef[]        // id, hash, mime, bytes, width, height (blob lives in IndexedDB)
  fonts:    FontRef[]
  templates: LayoutTemplate[]
}
Chapter { id, title, color, collapsed, notes, pageIds[] }
Page {
  id, title, notes, tags[], status: 'idea' | 'draft' | 'inked' | 'lettered' | 'done',
  background: Fill,                     // color or ImageFill
  layout: LayoutGraph,                  // panels created by splits / lines
  elements: Element[]                   // free shapes, images, text, balloons, groups (z-ordered)
}
LayoutGraph {
  gutter,
  nodes: { id, x, y, constraint: Free | OnBorder{side,t} | OnEdge{edgeId,t}, locked }[]
  edges: { id, a: nodeId, b: nodeId, gutter?: number }[]
  panels: { id, seed: {x,y}, fill?: ImageFill, border: Stroke, cornerRadius }[]  // faces, stable ids
}
ImageFill { assetId, offsetX, offsetY, scale, rotation, adjustments: Adjustment[] }
Element = Shape | ImageEl | TextEl | Balloon | Group      // all have transform, zLayer: 'below'|'above'
Balloon { kind: 'speech'|'thought'|'caption'|'shout'|'whisper', containment: 'float'|'contain'|'clip',
          containerPanelId?, tails: Tail[], text: RichText, padding, style }
```

### 3.4 How the panel layout engine works

The **live area** (page minus padding) is the outer boundary. Dividers are **edges** between **nodes**, and the regions they enclose are **faces**, which become **panels**.

- **Node constraints** keep the subdivision connected. A node can be free (a corner where lines meet), pinned to the page border, or pinned to another edge at parameter `t` (a T-junction). Moving one node re-solves the nodes that depend on it, so connected lines stay connected.
- **Gutters** come from insetting each face polygon by half the gutter on interior edges and by zero on the border, using clipper2 offsetting. Dragging a shared edge changes the faces on both sides, so neighbouring panels resize together and the gutter stays the same.
- **Stable panel identity.** After each edit, new faces are matched to old panels (by seed point and overlap) so images and balloons stay attached to the right panel.
- **Shape mode** ("split this panel vertically at 40 %") and **line mode** ("draw a line from here to there") both just add nodes and edges to the same graph.

---

## 4. How to use this roadmap

1. Work through the subtasks **in order**. Each one builds on the one before.
2. Paste the **Prompt** into a fresh Claude Code turn in this repository. Every prompt assumes the agent reads `ROADMAP.md` and `CLAUDE.md` first.
3. Before committing, check that `npm run check`, `npm test` and (from Phase 2 on) `npm run e2e` pass, and try the feature in the browser.
4. Commit with the given **Commit** message ([Conventional Commits](https://www.conventionalcommits.org/)). Tick the box in this file.
5. At each ★ **milestone**, use the app for real for a few minutes and write down anything awkward before moving on.

Shared rule for every prompt: *keep `src/core` free of DOM and Svelte imports; every change to the document goes through a command; add unit tests for core logic; follow the design tokens in `src/ui/theme`.*

---

## 5. Phase overview

| Phase | Goal | Outcome |
|---|---|---|
| 0 | Foundations | App shell, document model, command engine with undo/redo |
| 1 | Projects and pages | Create and save projects, chapters, page sorter, autosave |
| 2 | Canvas engine | Zoom/pan page, select, transform, layers, grouping |
| 3 | Panel layout engine | Splits, line/node dividers with gutters, templates, free shapes |
| 4 | Images in panels | Drop images into panels with cover fit, crop/pan/zoom inside frames |
| ★ | **MVP milestone** | Build and organize real comic pages with panels and art |
| 5 | Image editor | Adjustments, color to transparent, selective color |
| 6 | Lettering | Text, balloons, thought clouds, captions, contain or float |
| 7 | Export and weight | PNG/JPG/PDF/CBZ/.cbpm export to a folder, size dashboard |
| ★ | **v1.0 milestone** | Full human workflow from idea to print-ready file |
| 8 | Polish | Command palette, spread view, comic FX, gradient and transparency fills, snapshots, PWA |
| 9 | AI agent interface | Automation API, CLI, MCP server, page DSL, optional assistant |
| 10 | Quality and release | E2E and visual tests, performance, docs, deployment |

---

## Phase 0: Foundations

### 0.1 Scaffold the project
- [x] **What it does:** Creates the Vite + TypeScript + Svelte 5 app, linting, formatting, tests, folder structure and a `CLAUDE.md` with the project rules.

**Prompt**
```
Read ROADMAP.md (sections 2 and 3). Scaffold the project in this repository:
- Vite + Svelte 5 + TypeScript (strict mode), npm as package manager.
- ESLint (typescript + svelte plugins) and Prettier; scripts: dev, build, preview, check (svelte-check + tsc), lint, format, test (Vitest), e2e (Playwright, one smoke test that opens the app).
- Create the folder structure from ROADMAP.md §3.2 with placeholder index.ts files.
- Path aliases: @core, @canvas, @ui, @services.
- Add a .gitignore, .editorconfig, and a CLAUDE.md that states the architecture rules: src/core has no DOM/Svelte imports; all document mutations go through commands; core logic needs unit tests; use design tokens from src/ui/theme.
- Replace README.md with a short project description, how to run, and a link to ROADMAP.md.
Make sure `npm run check`, `npm test` and `npm run e2e` all pass.
```
**Commit:** `chore: scaffold Vite + Svelte 5 + TypeScript app with lint, test and e2e tooling`

### 0.2 Design system and app shell
- [x] **What it does:** Sets up the look and feel (dark and light themes, spacing, typography) and the main editor layout: top bar, left page sorter, center canvas, right inspector, bottom status bar.

**Prompt**
```
Build the design system and editor shell.
- src/ui/theme: CSS custom properties for color (dark default, light alternative; a warm "ink and paper" palette with one accent color), spacing scale, radii, shadows, font stacks (UI font: Inter via @fontsource), z-index scale, motion durations. Theme toggle saved to localStorage, respecting prefers-color-scheme.
- Base components in src/ui/components: Button (primary/secondary/ghost/icon), IconButton with tooltip, Toggle, Slider with numeric input, NumberField with units, Select, ColorPicker (swatches + hex + eyedropper where supported), Tabs, Panel (collapsible inspector section), Modal, Toast, ContextMenu, Kbd.
- Editor layout: top bar (project name, undo/redo, tool group, zoom, export button), resizable left sidebar (page sorter placeholder), center canvas area, resizable right inspector, bottom status bar (zoom %, cursor position in project units, save state, "weight" chip placeholder).
- Icons from lucide-svelte. Smooth but subtle transitions; respect prefers-reduced-motion.
- A /components dev route (or ?gallery) that shows every component in both themes.
Keep it accessible: focus rings, aria labels, keyboard operable menus.
```
**Commit:** `feat(ui): add design tokens, themes, base components and editor shell layout`

### 0.3 Core document model and schemas
- [x] **What it does:** Defines Project, Settings, Chapter, Page, LayoutGraph, Elements and Assets as Zod schemas with TypeScript types, unit conversion, versioned schema and migrations.

**Prompt**
```
Implement the core document model in src/core/model following ROADMAP.md §3.3.
- Zod schemas + inferred TypeScript types for Project, ProjectSettings, Chapter, Page, Fill/ImageFill, Adjustment, LayoutGraph (nodes with Free/OnBorder/OnEdge constraints, edges, panels), Element union (Shape, ImageEl, TextEl, Balloon, Group), AssetRef, FontRef, LayoutTemplate.
- IDs with nanoid and prefixed by kind (prj_, chp_, pg_, nd_, ed_, pnl_, el_, ast_).
- Internally store all geometry in millimetres with float precision; add src/core/model/units.ts for mm/in/px conversion at a given DPI.
- schemaVersion + a migration registry (migrate(json) -> latest) with one no-op migration as an example.
- Factory functions: createProject(settings), createChapter, createPage(settings) that produce valid defaults (a page's layout starts as one panel covering the live area).
- Page size presets: US comic (6.625×10.25 in), US comic with bleed, Manga B6/tankōbon, A4, A5, Letter, Webtoon strip (800×1280 px), Square.
- Selectors: getPage, getChapterOfPage, liveArea(settings) -> rect, pageRect, bleedRect.
- Exhaustive Vitest tests: schema round-trips, factories validate, unit conversion, migrations.
```
**Commit:** `feat(core): add document model, Zod schemas, unit conversion and migrations`

### 0.4 Command engine and undo/redo
- [x] **What it does:** Every change is a typed command with apply/invert, grouped into transactions, with undo/redo history and change events. This is also what the AI API will call later.

**Prompt**
```
Build the command engine in src/core/commands.
- A DocumentStore holding the current Project immutably (use Immer with patches). dispatch(command) applies it, records inverse patches, emits a 'change' event with the affected ids (project/chapter/page/element) and a source tag ('ui' | 'api' | 'agent' | 'system').
- Commands are plain serializable objects { type, payload } validated with Zod; a registry maps type -> handler. Start with: project.rename, settings.update, chapter.add/rename/remove/reorder/setColor, page.add/duplicate/remove/move/setTitle/setNotes.
- Transactions: store.transaction(label, fn) groups many commands into one undo step. Merge consecutive commands with the same mergeKey within 500 ms (for slider drags and nudges).
- History: undo(), redo(), canUndo/canRedo, a labelled history list, max 200 steps.
- A Svelte store adapter in src/ui/stores so components subscribe to slices.
- Wire undo/redo buttons and Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y.
- Unit tests for each command, inversion correctness (apply then undo deep-equals original), merging and transactions.
```
**Commit:** `feat(core): add command engine with transactions, undo/redo history and change events`

---

## Phase 1: Projects, chapters, pages and persistence

### 1.1 IndexedDB storage and autosave
- [x] **What it does:** Saves projects and image blobs in the browser (deduplicated by hash), autosaves after edits, and asks the browser to keep the data persistent.

**Prompt**
```
Implement persistence in src/services/storage using Dexie.
- Tables: projects (id, name, updatedAt, thumbnail, json), assets (hash primary key, blob, mime, bytes, width, height, refCount), thumbnails (pageId, blob, updatedAt), settings (key/value, e.g. remembered folder handles).
- AssetService.put(file|blob) computes SHA-256 and deduplicates; get(hash) returns a cached object URL; garbage-collect assets no project references.
- Autosave: subscribe to store 'change' events and save debounced (1 s idle, 10 s max) on a Worker-friendly path; show "Saving… / Saved / Error" in the status bar.
- On first project creation call navigator.storage.persist() and show the result in settings.
- Crash safety: write to a 'pending' slot first, then commit; on load, recover from pending if newer.
- Unit tests with fake-indexeddb.
```
**Commit:** `feat(storage): persist projects and deduplicated assets in IndexedDB with autosave`

### 1.2 Home screen and new-project wizard
- [x] **What it does:** Adds a home screen with recent projects as cover cards, and a wizard to create a project: page size preset or custom size, units, DPI, bleed, top/bottom padding, side margins and gutter, with a live page preview.

**Prompt**
```
Build the home screen and new-project wizard.
- Home: grid of project cards (cover = first page thumbnail, name, page count, chapter count, last edited, size on disk). Actions: open, rename, duplicate, delete (with confirm + 10 s undo toast), export .cbpm (stub for now). Search and sort (recent, name, size). Empty state with a friendly illustration and a "New comic" call-to-action.
- Wizard (modal, 3 steps): 1) name + reading direction; 2) page format: preset gallery from core presets or custom width/height with unit switch (mm/in/px) and DPI; bleed; permanent top and bottom padding; optional left/right margins; default gutter; 3) start with: blank, one chapter with N pages, or a layout template (placeholder list for now).
- Live SVG preview of the page showing trim, bleed, live area and gutter at true aspect ratio, updated as you type.
- Validation messages (e.g. padding larger than page).
- Router: #/ for home, #/project/:id for the editor.
```
**Commit:** `feat(projects): add home screen with project cards and new-project wizard with live page preview`

### 1.3 Page sorter with chapters
- [x] **What it does:** A PowerPoint-style left panel with page thumbnails, drag-and-drop reordering, multi-select, and chapters as collapsible, color-coded groups.

**Prompt**
```
Build the page sorter in the left sidebar.
- Chapters are collapsible sections with a color dot, title (double-click to rename), page count and a ⋯ menu (rename, color, add page, duplicate chapter, delete chapter, export chapter).
- Page thumbnails at true aspect ratio with page number (global and within chapter), title, status badge, and a small weight indicator (placeholder).
- Drag and drop to reorder pages within and across chapters, and to reorder chapters; show an insertion line; support multi-select (Ctrl/Shift click) and dragging several pages at once. All via commands (one undo step per drop).
- Keyboard: arrows to move selection, Ctrl+D duplicate, Delete remove, Ctrl+Shift+Up/Down to move pages, Enter to open.
- "+" buttons: add page after selection, add chapter. Right-click context menu with the same actions plus "Move to chapter ▸".
- Virtualize the list so 500 pages stays smooth. Thumbnails are generated lazily (placeholder for now: render page outline and panel shapes as SVG).
- Toggle between list view and a compact two-column grid.
```
**Commit:** `feat(sorter): add page sorter with collapsible chapters, drag-and-drop and multi-select`

### 1.4 Project settings
- [x] **What it does:** Lets you change the page format later. Changes apply to every page, with a choice to scale, keep position, or re-fit layouts.

**Prompt**
```
Add a Project Settings dialog (gear in the top bar).
- Edit name, reading direction, unit, DPI, width/height (preset or custom), bleed, top/bottom padding, side margins, default gutter.
- When page size or padding changes, ask how existing pages adapt: "Scale content proportionally", "Keep positions (anchor top-left)", or "Re-fit layout to the new live area, scale free elements". Implement these as one transaction with a preview of the current page before applying.
- Show the storage persistence status and a "Request persistent storage" button.
- Tests: changing settings keeps layout graphs valid (every node inside the live area, faces non-degenerate).
```
**Commit:** `feat(projects): add project settings dialog with global page format changes and content adaptation`

### 1.5 Story organizer
- [x] **What it does:** Story planning tools: notes per page, tags (characters, locations, events), status workflow, and a storyboard overview of all chapters.

**Prompt**
```
Add story organization features.
- Inspector "Page" tab when nothing is selected on the canvas: title, status (idea → draft → inked → lettered → done), notes (markdown textarea with preview), tags in three typed groups: characters, locations, events, with autocomplete from tags used across the project.
- Storyboard view (toggle in top bar): a zoomable grid of all pages grouped by chapter, large thumbnails with title, status color strip and tag chips; filter by tag or status; drag to reorder here too.
- Chapter outline: per chapter, a synopsis field and a list of events with which pages they appear on.
- Project stats: pages per status, pages per chapter, most used characters.
```
**Commit:** `feat(story): add page notes, tags, status workflow, storyboard view and chapter outlines`

---

## Phase 2: Canvas engine

### 2.1 Konva stage with page, zoom and overlays
- [x] **What it does:** Draws the current page on a Konva canvas at real size. Adds zoom, pan, fit-to-screen, rulers, and toggles for trim, bleed, live area and grid overlays.

**Prompt**
```
Create the canvas renderer in src/canvas.
- A Renderer class that takes the store and a container element, builds Konva layers: background, belowPanels, panels, abovePanels, overlays (guides, bleed, selection), and re-renders only the elements whose ids changed (from store change events).
- World units are mm; convert to screen with zoom. Zoom with Ctrl+wheel / pinch around the cursor, pan with Space+drag, middle mouse or two-finger scroll; zoom presets (fit page, fit width, 100% = physical size at screen DPI, 200%), zoom % in the status bar.
- Overlays (toggle buttons + View menu): trim line, bleed area (tinted), live area / padding (dashed), safe area, grid (configurable spacing), center lines.
- Rulers on top/left in project units with cursor markers; drag from a ruler to create a guide; guides stored per page (or per project, user choice).
- Cursor position readout in project units.
- Keep the canvas crisp on HiDPI displays.
```
**Commit:** `feat(canvas): add Konva renderer with zoom/pan, rulers, guides and page overlays`

### 2.2 Selection, transform and snapping
- [x] **What it does:** Select, marquee-select, move, resize and rotate elements with handles. Snaps to guides, margins and other objects with smart guides. Includes nudging and z-order.

**Prompt**
```
Implement selection and transform tools.
- Tool system (src/canvas/tools) with an active tool and a shared pointer pipeline; start with Select (V) and Hand (H).
- Click to select, Shift-click to add, marquee drag to box-select, Esc to clear. Konva.Transformer with resize (Shift = keep ratio, Alt = from center), rotate (Shift = 15° steps), multi-selection transforms.
- Snapping to: guides, grid, page/trim/live-area edges, centers, other elements' edges and centers; show smart guide lines and distance labels; hold Ctrl to disable snapping temporarily; snap settings in View menu.
- Arrow keys nudge 1 mm (Shift = 10 mm), merged into one undo step.
- Z-order: Bring forward/backward/to front/to back (Ctrl+] / Ctrl+[ ...), and "Move above panels / below panels" (switches zLayer).
- Copy/cut/paste/duplicate (Ctrl+C/X/V/D) with offset; paste between pages.
- Inspector "Transform" section: X, Y, W, H, rotation, lock ratio, with unit-aware fields.
- All changes dispatch commands; dragging produces one undo step.
```
**Commit:** `feat(canvas): add selection, transformer, smart-guide snapping, nudging, z-order and clipboard`

### 2.3 Layers panel
- [x] **What it does:** A layers list (tab in the right sidebar) showing every element in its layer (below panels, panels, above panels) with visibility, lock, rename and drag reordering.

**Prompt**
```
Add a Layers tab to the right sidebar.
- Tree: "Above panels" elements, "Panels" (each panel with its image fill and contained balloons as children), "Below panels" elements, "Background".
- Each row: type icon, name (double-click rename), eye (visibility), lock, and a small thumbnail. Selecting rows selects on canvas and vice versa; hover highlights on canvas.
- Drag to reorder and to move items between above/below groups and into/out of groups.
- Locked elements cannot be selected on canvas; hidden ones are not exported (setting).
```
**Commit:** `feat(canvas): add layers panel with visibility, locking, renaming and drag reordering`

### 2.4 Grouping, alignment and distribution
- [x] **What it does:** Group and ungroup shapes, text and images (nested groups allowed), double-click to edit inside a group, plus align and distribute tools.

**Prompt**
```
Implement grouping and alignment.
- Group (Ctrl+G) / Ungroup (Ctrl+Shift+G) any mix of shapes, images, text and balloons; nested groups allowed; group transforms propagate to children; group bounding box in the inspector.
- Double-click a group to "enter" it (other content dims), Esc to exit.
- Align left/center/right/top/middle/bottom relative to selection, page, live area or a key object; distribute horizontally/vertically and by equal spacing. Toolbar in the inspector when 2+ items are selected.
- Commands: group.create, group.dissolve, element.align, element.distribute; tests for transform math (rotated groups, nested groups).
```
**Commit:** `feat(canvas): add nested grouping with isolation mode, alignment and distribution tools`

---

## Phase 3: Panel layout engine

> This is the heart of the app. Spend time on tests, because every later feature depends on this geometry being correct.

### 3.1 Geometry and planar-graph core
- [x] **What it does:** A pure, tested geometry library: vectors, segments, polygons, intersections, a planar graph with constrained nodes, face extraction, and gutter insets.

**Prompt**
```
Build src/core/geometry and src/core/layout/graph (pure TS, no DOM). See ROADMAP.md §3.4.
- Vector/segment/polygon utilities: intersection, point-on-segment parameter t, closest point, polygon area/centroid/contains, bounding box, robust epsilon comparisons.
- LayoutGraph solver: node positions from constraints (Free, OnBorder{side,t}, OnEdge{edgeId,t}); resolving order handles chains of T-junctions; detect cycles in dependencies and reject them.
- Face extraction with a half-edge structure: given the live-area rectangle as the outer boundary plus interior edges, return the list of faces as polygons (support any angle, not only orthogonal).
- Gutter insets using clipper2-js offsetting: interior edges inset by gutter/2 (or the edge's own gutter override), border edges by 0; drop faces that collapse; return panel polygons.
- Stable panel identity: matchPanels(oldPanels, newFaces) keeps ids by seed-point containment, falling back to max overlap; new faces get new ids; report merged/split panels.
- Validation: no crossing edges without a node, no dangling edges (or auto-remove them), minimum panel size.
- Property-based tests with fast-check (random splits always produce faces that tile the live area minus gutters) plus targeted tests for T-junctions, diagonals and merges.
```
**Commit:** `feat(layout): add geometry library and planar-graph layout solver with gutter insets and stable panel ids`

### 3.2 Split tool (shape mode)
- [x] **What it does:** Click a panel to split it horizontally, vertically or along a drawn angle. Gutters stay constant, and dragging a shared border resizes all neighbouring panels together.

**Prompt**
```
Add the Split tool (S) on top of the layout graph.
- Hover a panel to preview a split line through the cursor (horizontal by default, Tab toggles vertical, drag to draw an angled cut across the panel). Click commits: adds two border/edge-constrained nodes and an edge, as one command (layout.split).
- Numeric split from the inspector: "Split into N rows / N columns" with ratios (e.g. 1:2:1).
- Dragging a divider (in Select tool, dividers are hit-testable with a resize cursor) moves its nodes; every panel touching that divider updates live, gutter preserved; Shift constrains to keep the angle; values snap to thirds/halves/guides.
- Merge panels: select a divider and press Delete, or select two adjacent panels and choose "Merge".
- Panel inspector: border width/color/style (solid, dashed, none), corner radius, background color, per-edge gutter override.
- Visual polish: gutters drawn as the page color, hovered panel highlighted, divider handles appear on hover.
- E2E test: split a page into a 3-row layout, split the middle row into 2, drag the shared divider, check all three panels resize and gutter widths stay equal.
```
**Commit:** `feat(layout): add split tool with linked divider dragging, merging and panel styling`

### 3.3 Line and node tool (line mode)
- [x] **What it does:** Draw divider lines that connect at nodes. Nodes anchor to page edges or other lines (T-junctions). Moving a node moves every connected line, and the panels update live.

**Prompt**
```
Add the Line tool (L) and node editing.
- Click-click to draw a polyline of dividers; each click creates/joins a node. Clicking on the live-area border creates an OnBorder node; clicking on an existing edge creates an OnEdge node (T-junction) splitting that edge; clicking an existing node reuses it. Enter/double-click to finish, Esc cancels.
- Node handles visible in Select tool when a divider is selected or with N (toggle "Show nodes"); different glyphs for corner, T-junction and border anchor; drag a node and all connected edges follow, constrained nodes slide along their host edge/border; locked nodes (padlock) cannot move.
- Context menu on node: lock/unlock, detach (convert T-junction to free), delete (removes node and merges edges where possible).
- Live recomputation of faces/panels during drag at 60 fps (throttle face extraction with requestAnimationFrame; keep the last valid layout if a drag would create an invalid one and show a red hint).
- Mixed use: lines and splits operate on the same graph.
- Tests for node drag propagation through chained T-junctions.
```
**Commit:** `feat(layout): add line tool with anchored nodes, T-junctions and live node dragging`

### 3.4 Gutters, borders and bleed panels
- [x] **What it does:** Fine control over layout style: global and per-edge gutter width, border styles, rounded corners, and full-bleed panels that extend to the page edge.

**Prompt**
```
Extend panel styling.
- Page layout settings: gutter width (default from project), outer border behavior: "stop at live area" or "extend to trim" or "extend to bleed" per panel side (so a panel can bleed off the page edge on one or more sides).
- Per-edge gutter override (e.g. wider horizontal gutters than vertical); a "gutter ratio" quick setting.
- Border styles: width, color, dash pattern, rough/inked look (slight jitter), double line; corner radius per panel; "borderless" panels.
- Inspector shows the panel's real size in project units and its area percentage of the page.
```
**Commit:** `feat(layout): add per-edge gutters, bleed-extending panels and rich border styles`

### 3.5 Layout templates
- [x] **What it does:** A gallery of ready-made page layouts (grids, 9-panel, splash, manga, diagonal action). You can also save your own layouts as templates and apply them to any page.

**Prompt**
```
Add layout templates.
- Templates are serialized LayoutGraphs in normalized live-area coordinates (0..1), so they adapt to any page size.
- Built-in set (at least 16): full splash, 2 rows, 3 rows, 2×2, 2×3, 3×3 (nine-panel), widescreen strips, big top + 3 bottom, L-shape, inset-friendly, manga action diagonals, staggered, vertical webtoon beats, conversation grid.
- Template gallery (drawer from the left toolbar) with SVG thumbnails, search, favorites, categories (Grid, Action, Manga, Splash, Mine).
- "Save layout as template" from the current page; templates stored in the project and optionally in a global library (IndexedDB settings table).
- Applying a template to a page with existing panel images keeps images on panels by reading order where possible; confirm before replacing.
- Apply to multiple selected pages in the sorter.
```
**Commit:** `feat(layout): add built-in and user layout templates with gallery and multi-page apply`

### 3.6 Free shapes
- [x] **What it does:** Rectangles, ellipses, polygons, stars/bursts and freeform paths that sit above or below the panels, either as decoration or as frames that hold images (for inset panels, circular flashbacks, and so on).

**Prompt**
```
Add free shape tools.
- Tools: Rectangle (R), Ellipse (E), Polygon (click points), Star/Burst (points, inner radius, jitter), Pen/freeform path (click for corners, drag for Bézier handles; edit points afterwards).
- Shape properties: fill (color, gradient, none), stroke (width, color, dash), opacity, corner radius (rect), blend mode, drop shadow.
- "Acts as panel" toggle: the shape becomes an image frame (same image-fill behavior as layout panels) and can have its own gutter-colored outline ("inset panel" look).
- Layer placement: above panels (default) or below panels.
- Optional "knock out" for shapes above panels: draws a gutter-width page-colored stroke around the shape so it looks cut into the layout.
```
**Commit:** `feat(shapes): add rectangle, ellipse, polygon, burst and pen tools with frame and knockout options`

---

## Phase 4: Images in panels

### 4.1 Asset library and import
- [x] **What it does:** Import images by drag-and-drop, paste or file picker into a project asset library with thumbnails, size info, usage count and optional downscaling to print DPI.

**Prompt**
```
Build the asset library.
- Import via drag-and-drop onto the app, paste from clipboard, or file picker (PNG, JPG, WebP, GIF first frame, SVG rasterized). Multiple files at once with a progress toast.
- Library drawer: grid of thumbnails with name, pixel size, file size, "effective DPI at current use", usage count, transparency indicator (checkerboard); search, sort, filter (unused, transparent, oversized).
- On import, if an image is much larger than needed for the page at project DPI, offer "Downscale to X px (saves Y MB)" (do it in a Worker with OffscreenCanvas, high-quality resampling).
- Replace asset (keeps all usages), rename, delete (warn if used), "Remove unused assets".
- Generate thumbnails in a Worker; store in IndexedDB.
```
**Commit:** `feat(assets): add asset library with drag-drop/paste import, thumbnails, usage stats and smart downscaling`

### 4.2 Image fill for panels, shapes and background
- [x] **What it does:** Drop an image onto a panel, a frame shape or the page background and it fills the shape (cover fit). Double-click to pan, scale and rotate it inside the frame, with a ghost preview of the hidden parts. Images follow when the panel is reshaped.

**Prompt**
```
Implement image fills.
- Drag an asset (from the library or straight from the OS) over the canvas: the panel/frame/background under the cursor highlights; drop assigns ImageFill (command panel.setImage). Initial transform = cover fit, centered.
- Rendering: Konva group clipped to the panel polygon (clipFunc) with the image inside.
- Crop mode: double-click a filled panel (or press Enter) → the full image shows semi-transparent outside the frame; drag to pan, wheel/handles to scale, rotate handle; buttons: Fill (cover), Fit (contain), Center, Reset, Flip H/V. Esc or click outside to finish. One undo step per crop session.
- ImageFill transform stored relative to the panel's bounding box (center offset as a fraction, scale relative to cover scale) so reshaping the panel keeps the framing sensible.
- Swap images between two panels by dragging one filled panel onto another with Alt.
- Inspector "Image" section: asset name, effective DPI with warning color under 150/300 DPI, opacity, blend mode, "Edit image…" button (Phase 5).
- Page background accepts an image fill too (cover the full bleed area).
```
**Commit:** `feat(images): add cover-fit image fills for panels, frames and backgrounds with in-frame crop mode`

**Notes:** Image fills are clipped in the shape's draw function (native canvas clip) rather than with a Konva `clipFunc`; hit areas stay the outline. Commands: `panel.setImage`, `image.setFill`, `image.updateFill`, `panel.swapImages`, `page.setBackground`. Since 4.3, dropping on an empty area makes a floating image; Ctrl-drop sets the page background.

### 4.3 Floating images and panel break-outs
- [x] **What it does:** Place transparent PNGs as free objects above or below panels, for characters breaking out of a panel, overlays and textures.

**Prompt**
```
Add free image elements.
- Drop an asset onto the gutter/empty area (or hold Shift while dropping onto a panel) to create a floating ImageEl at its natural size scaled to fit 50% of the page.
- Supports transform, opacity, blend modes (multiply, screen, overlay…), flip, lock aspect.
- "Break out of panel" helper: select a floating image and a panel → the image is duplicated as the panel's fill (clipped) and a floating copy above, so the character appears inside the panel and spilling over the border; a mask brush is out of scope, but provide an "erase outside panel above this line" simple polygon mask on the floating copy.
- Layer placement above/below panels as with shapes.
```
**Commit:** `feat(images): add floating transparent image elements with blend modes and panel break-out helper`

**Notes:**
- Drops: the gutter, the margins or anywhere outside a drawn panel create a floating image; Shift-drop floats over panels and frames; Ctrl-drop sets the page background.
- Panels and elements can't be selected together, so "Break out of panel" lives in the floating image's inspector and offers the panel under the image's center (or a list of overlapped panels). Agents use the `image.breakOut` command with explicit ids.
- The mask (`ImageEl.mask`) keeps a polygon (the panel outline) plus everything above or below a horizontal line, in box-normalized coordinates so it moves with the image. The line defaults to where the panel edge crosses the image's center and is adjustable in the inspector.
- Floating images stretch to their box when the aspect lock (`ImageEl.lockAspect`, per image) is off.
- Below-elements, panels and above-elements now share one Konva layer so blend modes mix with the panel art underneath.

### ★ MVP milestone
Create a project, define the page format, organize chapters, lay out panels with splits and lines, and drop art into them. Your work is saved automatically. Use it for a day before continuing.

**Reached** with 4.3 (commit `273b9f4`).

---

## Phase 5: Image editor

### 5.1 Non-destructive filter pipeline
- [x] **What it does:** An adjustment stack per image use (brightness, contrast, saturation, exposure, hue, temperature, colorize, grayscale, invert, threshold, posterize, blur, sharpen), rendered fast with WebGL and cached.

**Prompt**
```
Build the image adjustment pipeline in src/services/imaging.
- Adjustments are serializable ({type, params, enabled}) and stored on ImageFill/ImageEl, never altering the original asset.
- WebGL2 renderer: one shader pass per adjustment (or fused where simple), ping-pong framebuffers, output to an ImageBitmap cached by (assetHash, adjustments hash, target size). Canvas 2D Worker fallback when WebGL is unavailable.
- Adjustments: brightness, contrast, exposure, saturation, vibrance, hue shift, temperature/tint, colorize (hue + strength, preserving luminance), grayscale (with channel mix), invert, threshold (level, smooth), posterize (levels), gaussian blur, unsharp mask, levels (black/white/gamma).
- Preview renders at screen resolution; export renders at full resolution.
- Unit tests for the CPU reference implementation of each adjustment on small pixel arrays; a visual test comparing WebGL vs CPU within tolerance.
```
**Commit:** `feat(imaging): add non-destructive WebGL adjustment pipeline with CPU fallback and caching`

**Notes:**
- The CPU formulas in `src/core/imaging` are the spec: they run in Node and unit tests, and the GLSL in `src/services/imaging/shaders.ts` mirrors them. An e2e test checks that WebGL and CPU differ by at most 3/255 for every adjustment.
- Pixels are straight-alpha sRGB. Blur works on premultiplied values. Radii are given in asset pixels and scaled to the render size, so previews match exports.
- `ImagingPipeline` caches bitmaps by (asset hash, size, active stack) in a 256 MB LRU and falls back to the CPU in a Worker (then the main thread) when WebGL2 fails. Disabled and no-op steps don't count toward the cache key.
- Floating images are adjusted through the `{ kind: 'image' }` image target; agents use `image.setAdjustments`.

### 5.2 Color to transparent (chroma key)
- [x] **What it does:** Pick a color in the image with an eyedropper and make it transparent, with tolerance, edge softness, contiguous or global mode, and several keys at once. Optionally save the result as a new PNG asset.

**Prompt**
```
Add a "Color to transparent" adjustment.
- Eyedropper on the image preview picks a key color (show the picked swatch); support up to 4 keys.
- Params per key: tolerance (in perceptual color distance, use OKLab), softness/feather, mode: global or contiguous (flood fill from clicked points, computed on CPU in a Worker and uploaded as a mask texture).
- Edge cleanup: despill (remove key-color fringe), choke/expand the alpha by N px.
- Checkerboard background preview and a toggle to view the mask.
- "Bake to new asset": produces a PNG with alpha, adds it to the library and swaps the usage to the new asset (original kept).
```
**Commit:** `feat(imaging): add multi-key color-to-transparent with tolerance, feather, contiguous mode and bake to PNG`

**Notes:**
- Keys live in the adjustment's `keys` parameter. Each key is `{ color, tolerance, softness, mode, seeds }`, with seeds as normalized (x, y) pairs so they work at any resolution. Tolerance 100 is an OKLab distance of 0.35; softness 100 adds a 0.25 soft edge.
- Contiguous masks are a 4-neighbour flood fill (one bit per key) computed in the imaging Worker and uploaded as an `R8UI` texture.
- Despill removes each key's chroma direction in OKLab. Choke/expand is a separable min/max on alpha; expanded pixels take their most opaque neighbour's color.
- The image editor modal is introduced here (eyedropper, swatches, seeds, mask view, checkerboard). Bake renders the full-size image through the pipeline, stores a PNG asset named "… (edited)" and points the use at it without adjustments, as one undo step.

### 5.3 Selective color and mono-color modes
- [x] **What it does:** Keep one chosen color (and nearby shades) while the rest becomes black and white, or show only shades of the chosen color. Useful for dramatic, high-impact scenes.

**Prompt**
```
Add a "Selective color" adjustment.
- Pick a target color with the eyedropper or a color picker; params: hue range, saturation/lightness tolerance, falloff smoothness.
- Modes:
  1) Color splash: target colors keep their color, everything else becomes grayscale (with adjustable desaturation amount and optional contrast boost).
  2) Mono tint: the whole image becomes shades of the target color (duotone from black → target → white).
  3) Isolate: only pixels close to the target remain; others become white, black or transparent (user choice), useful to extract lineart or a specific element.
- Presets: "Noir red", "Blue night", "Golden flashback", "Toxic green", "Ink only (black)".
- Works per panel or on floating images, combinable with other adjustments in the stack.
```
**Commit:** `feat(imaging): add selective color with color-splash, mono-tint and isolate modes plus presets`

**Notes:**
- Selection weight = hue band × HSV-saturation band × HSL-lightness band, each with a smoothstep falloff. The rest is changed by strength × (1 − weight).
- In mono tint the unselected pixels become a black → target → white duotone and the selected ones keep their color. Isolate can also make them transparent (it changes alpha, so it has its own GPU pass).
- Parameters can declare `when` (shown only for some modes). Color parameters get an eyedropper that samples the original image. The five presets are `SELECTIVE_COLOR_PRESETS` and fill unspecified settings with defaults.

### 5.4 Image editor UI
- [x] **What it does:** An editor window with before/after comparison, histogram, a reorderable adjustment stack, presets, and copy/paste of adjustments between images.

**Prompt**
```
Build the Image Editor modal (opened from the inspector or by pressing I on a filled panel/image).
- Large preview with zoom, before/after split slider, checkerboard for transparency.
- Right column: adjustment stack (add from a categorized menu, drag to reorder, toggle, delete, collapse), each with sliders + numeric inputs and double-click to reset.
- Live RGB/luma histogram.
- Presets: built-ins and user-saved (stored in global settings); preview thumbnails of presets applied to the current image.
- Copy adjustments / Paste adjustments (also from the canvas context menu), apply to all selected images.
- Apply / Cancel (all edits are one undo step); "Bake to new asset" for any stack.
```
**Commit:** `feat(imaging): add image editor modal with before/after, histogram, adjustment stack and presets`

**Notes:**
- I, the inspector's "Edit image…" and the canvas menu open the editor. Right-clicking a panel now selects it so the menu can act on its image.
- Zoom: Fit or 10–800 % (buttons, Ctrl+wheel). The preview renders at screen resolution, capped at 6 MP. The histogram is sampled from a 256 px copy of each render.
- Steps reorder by dragging their header or with the arrow keys on the grip.
- Presets: 12 built-ins (7 looks plus the selective color ones), plus user presets stored under `imaging.presets` in the IndexedDB settings table. Thumbnails render one at a time from a 96 px copy.
- Copy/paste goes through `editor.adjustmentClipboard`. Pasting from the canvas menu gives every selected panel, frame or floating image a fresh-id copy in one transaction; pasting inside the editor replaces the draft.
- Global shortcuts ignore keys from inside an open `<dialog>`, so Esc and Ctrl+Z in a modal no longer reach the canvas.

---

## Phase 6: Text, balloons and lettering

### 6.1 Text boxes and fonts
- [x] **What it does:** Text boxes with font family, size, weight, italic, color, outline, shadow, alignment, spacing, vertical orientation, rotation and auto-fit, using bundled comic fonts or your own uploaded fonts.

**Prompt**
```
Add text elements and font management.
- Text tool (T): click to create an auto-width text, drag to create a fixed box; edit in place with a positioned contenteditable overlay synced to Konva text rendering.
- Properties: font family, size (pt, converted from mm at project DPI), weight (100–900 where available), italic, all caps, color, outline (width/color, outside), shadow, alignment (left/center/right/justify), vertical alignment, line height, letter spacing, orientation (horizontal or vertical stacked/top-to-bottom for manga), rotation, auto-fit modes: none / shrink text to box / grow box to text.
- Bundled fonts via @fontsource: Bangers, Comic Neue, Patrick Hand, Luckiest Guy, Kalam (+ Inter); a Font manager to upload TTF/OTF/WOFF2 stored as project assets and registered with the FontFace API; font preview dropdown rendering each name in its own face.
- Text styles: save named styles (e.g. "Dialogue", "Caption", "SFX") at project level and apply them; editing a style updates all linked text.
- Make sure fonts are loaded before rendering thumbnails or exporting.
```
**Commit:** `feat(text): add text boxes with rich typography, vertical text, auto-fit, custom fonts and text styles`

**Notes:**
- Schema 6: text styles gained `shadow`, letter spacing became a share of the font size, text got an `autoWidth` auto-fit mode and a `styleId` link, the project gained `textStyles` (seeded with Dialogue, Caption and SFX, fixed ids `tst_dialogue`, `tst_caption`, `tst_sfx`), and `FontRef` gained `hash`, `fileName`, `mime`, `bytes`, `weight` and `italic`.
- Layout lives in `src/core/text` (pure): word wrap, justify, letter spacing, vertical columns read right to left, shrink-to-fit by binary search, and `fitText` for auto-width and grow-height boxes. Measuring is pluggable: Node uses rough per-character widths; the canvas installs a 2D-canvas measurer (`src/canvas/text.ts`).
- Commands: `text.update`, `textStyle.add|update|remove` (updating a style restyles every linked text on every page), `font.add|remove`. `element.add` and `element.transform` refit auto-sized text; resizing auto-width text by hand turns it into grow-height. Restyling a linked text by hand detaches it.
- Canvas text is drawn from the layout: the outline is stroked at twice its width under the fill so it sits outside the letters, and the shadow is drawn once underneath. Web fonts load on demand (`loadFonts`), and text is redrawn when they finish.
- Text tool (T): click starts auto-width text anchored per alignment, drag draws a fixed box, click a text to edit it. Double-click or Enter edits in place with a `contenteditable="plaintext-only"` overlay (native spellcheck, plain-text paste). Esc, Ctrl+Enter or clicking outside finishes; an emptied text is deleted, and a new empty one is never added.
- Inspector "Text" panel: text style (apply, save as new, rename, delete, update from selection, detach), font picker that shows each family in its own face (search, keyboard), size in pt, weight, italic, all caps, color, alignment, vertical alignment, line height, letter spacing, direction, box mode, outline, shadow.
- Font manager: upload TTF/OTF/WOFF/WOFF2 (checked with the FontFace API, stored by hash with the images, family, weight and style guessed from the file name and editable before adding). `FontRegistry.sync` registers a project's fonts when the editor opens.
- Page thumbnails draw real text (SVG) from the same layout. Exports (7.1) will call `loadFonts` and `FontRegistry.sync` before rendering.
- Also fixed: small selections hide their side handles so a double-click reaches the element; pressing a handle without moving no longer adds an undo step; the document can no longer scroll behind the app (hidden labels in the inspector stretched it).

### 6.2 Speech balloons, thought clouds and captions
- [x] **What it does:** Balloon tools for speech (oval or rounded), thought clouds with trailing bubbles, caption boxes, shouts/bursts, whispers and electronic speech, with draggable curved tails and auto-sizing around the text.

**Prompt**
```
Add balloon elements.
- Balloon tool (B) with a kind picker: speech-oval, speech-rounded-rect, thought-cloud, caption-box, shout-burst, whisper (dashed), electronic (jagged/radio), narration with tab.
- The balloon body auto-sizes around its text with padding (and a configurable aspect preference); manual resize switches to fixed size with text auto-fit.
- Tails: drag the tip handle to point at a speaker; tail base width, curve (bend handle), and optional multiple tails; thought clouds use a trail of shrinking ellipses instead of a tail; captions have no tail.
- Linked balloons: connect two balloons with a narrow bridge ("continued speech").
- Style: fill, stroke width/color, cloud bumpiness, burst spikes, shadow; default styles per kind configurable in project settings.
- Generate all shapes as paths in src/core (pure geometry) so they export identically.
```
**Commit:** `feat(balloons): add speech, thought, caption, shout, whisper and electronic balloons with draggable tails`

**Notes:**
- Schema 7: balloons gained `autoSize`, `aspect`, `look` (points, depth, jitter), `shadow` and `link` (bridge to another balloon); the kind list gained `narration`; the project gained `balloonStyles` (saved look per kind). Old balloons load at a fixed size.
- Geometry lives in `src/core/balloons` (pure): bodies per kind as path commands (ellipse, rounded rect, cloud of cubic bumps, burst, zigzag, caption box, narration box with a tab), seeded by the balloon id so irregular outlines never change. Tails are tapered quadratic curves (electronic: a lightning bolt; thought: three shrinking bubbles), with the base hidden inside the body. `balloonTextArea` gives the box the text flows in, `fitBalloonBox` the body that fits a text block wrapped to the aspect preference (never narrower than the longest word), keeping the center. `pathToSvg` and `tracePath` draw the same paths in SVG and on canvas.
- Drawing (`src/canvas/balloons.ts`): body and tails are stroked at twice the width and then filled, so they merge into one outline; the shadow is drawn on its own underneath. Linked balloons get a bridge drawn just above the higher one, covering both outlines where it joins them.
- Commands: `balloon.update` (kind, fill, outline, padding, fit, aspect, look, shadow, speaker; a kind change resets the look and the whisper dash and adds a tail if needed), `balloon.setTails` (merges drags into one undo step; captions refuse tails), `balloon.link` (one bridge per pair), `balloon.setDefault`. Auto-sized balloons refit whenever their text or style changes; a manual resize turns fitting off and the text then shrinks to fit. Resizing or rotating a balloon no longer moves its tail tips (moving it, or scaling a group, still does).
- Balloon tool (B, kind menu on the toolbar button): click adds a balloon that grows around the text as you type; drag draws a fixed size; click an existing balloon or text to edit it. A balloon left empty after clicking is removed again. New balloons take the kind's saved look and link the Caption or Dialogue text style.
- With one balloon selected, each tail shows a tip dot (drag to point at the speaker, Alt-click to remove) and a bend ring. The inspector's Balloon panel has kind, fill, outline, padding, fit and shape, bumps/spikes/teeth, irregularity, shadow and "Use for new … balloons"; the Tails panel adds, removes, widens and bends tails; Linked balloon picks the balloon this one continues into.
- Page thumbnails draw balloons from the same paths.

### 6.3 Contain-in-panel or float
- [x] **What it does:** Each balloon or text box can float above everything, be contained inside the panel behind it (kept inside its edges and following the panel when the layout changes), or be clipped by the panel edge.

**Prompt**
```
Implement balloon/text containment.
- containment: 'float' | 'contain' | 'clip', and containerPanelId. When a balloon is dropped over a panel with containment ≠ float, it attaches to that panel (shown as a child in the layers panel).
- contain: while dragging/resizing, clamp the balloon body inside the panel polygon (minus an inner margin); if the panel shrinks, push the balloon back inside or shrink it with text auto-fit; tail tip may optionally leave the panel.
- clip: balloon is rendered clipped by the panel polygon (classic balloon cut by the border).
- float: rendered above all panels, ignores layout changes.
- Positions of attached balloons are stored relative to the panel bbox so they follow layout edits and template changes.
- Inspector toggle with three icons; default per kind in settings.
- Tests: clamping math for convex and non-convex panels, re-attachment when moving across panels.
```
**Commit:** `feat(balloons): add float, contain and clip modes with panel attachment that follows layout edits`

**Notes:**
- Schema 8: text elements gained `containment` and `containerPanelId` (balloons already had them); the project gained `containmentDefaults` (placement per balloon kind and for text). Old text loads as `float`. Built-in defaults: captions and narration `contain`, everything else `float`.
- Clamping (`src/core/balloons/containment.ts`, pure): the allowed moves are found exactly with a Minkowski sum (clipper2-js) of the shape's outline along the panel outline, subtracted from the panel, so non-convex panels (L shapes, slants) work; `containFit` binary-searches the largest scale at which a too-big shape fits. Only the body is kept inside (1.5 mm margin); tails may leave the panel.
- Attachment is a store fixup (`registerFixup`, new in `DocumentStore.commit`): after every command, contained and clipped top-level elements that moved, were added or changed mode attach to the panel under their center; the rest follow their panel's bounding-box change (contained ones move with their tails, clipped ones move and keep tails pinned), then contained ones are pushed back inside or shrunk (auto-sized balloons switch to fixed size, text to shrink-to-fit). The fixup's changes join the same undo step, so moving a divider and the captions that follow it undo together. Positions stay absolute in the document; following panel edits replaces storing them relative to the bbox. Templates re-link attached text as well as balloons.
- Commands: `element.setContainment` (top-level balloons and text; grouped elements can only float) and `project.setContainmentDefault`.
- Canvas: dragging a single contained element clamps it live; clipped elements are drawn through a clip of their panel's polygon (page thumbnails too).
- UI: a Placement panel in the inspector (Float / Keep inside / Clip, plus "In panel N"); the layers panel lists attached elements under their panel; Project settings has a "Lettering placement" section with the default per kind and for text.

### 6.4 SFX lettering
- [x] **What it does:** Big sound-effect text: text on a path, arc, wave and perspective warps, gradient fill, and multiple outlines.

**Prompt**
```
Add an SFX text type.
- Convert text to a stylized SFX element: warp presets (arc, bulge, wave, rise, perspective, shake), text on a custom path (draw with the pen tool then attach), per-letter rotation/scale jitter with a seed.
- Fills: solid, linear/radial gradient, image pattern; up to three stacked outlines with different widths/colors; extrude/3D-ish offset shadow.
- Render glyph outlines via opentype.js so warps are vector-accurate and export cleanly.
```
**Commit:** `feat(text): add SFX lettering with warps, text on path, gradients and stacked outlines`

**Notes:**
- Schema 9: a new `sfx` element type with the words, font face, letter spacing, `warp` (none, arc, bulge, wave, rise, perspective, shake, with an amount from -1 to 1), `stretch`, `path` (a baseline normalized to the box, with a start offset), `jitter` (rotation, size, seed), `fill` (solid, linear or radial gradient with stops, or a tiled image pattern), up to three `outlines`, `extrude` and `shadow`. Older projects load unchanged.
- Geometry (`src/core/sfx`, pure): letters are laid out in em units from an `SfxFont` (metrics, glyph outlines, kerning), jittered per letter from a seeded sequence (editing a letter does not reshuffle the others), flattened and bent by the warp, then fitted to the box (keeping proportions, or stretched). On a path, letters stand on the curve and span it from the start offset. Each glyph also gets the warp's local matrix so letters without outlines can be drawn as text.
- Outlines come from the font files with opentype.js (`src/services/fonts/outlines.ts`): the bundled fonts' WOFF files, and uploaded TTF, OTF and WOFF fonts from the asset store. opentype.js cannot read WOFF2 (Inter, and uploaded WOFF2 files), so SFX in those fonts are drawn letter by letter as text through the per-glyph matrices. The canvas redraws once a face's outlines load.
- Drawing (`src/canvas/sfx.ts`): shadow, then the extruded depth (the silhouette repeated along the direction), then the outlines from the outermost in (each stroked at the running width), then the fill. Page thumbnails draw the outlines when they are loaded.
- Commands: `sfx.update` (merges drags), `text.toSfx` (same id and box; keeps font, color, outline and shadow), `sfx.attachPath` (takes the pen path's place and removes the shape; the box grows above the path by an estimate of the letter height), `sfx.detachPath`. Image patterns count as asset uses (the tile is the frame) and fall back to a color when the image is deleted. Page size changes scale outline widths, depth and tile size.
- UI: the SFX tool (X) drops "BOOM!" with a box sized to the word, or draws a box; text boxes have "Convert to SFX lettering". The inspector has SFX (text, font, weight, italic, spacing), Shape (warp and amount, stretch, "Put on selected path" when a pen path is selected too, start along the path, jitter and shuffle), Fill and outlines, and Depth and shadow panels.

### 6.5 Lettering helpers and script import
- [x] **What it does:** Reading-order numbers, word counts with a density warning, find and replace across the project, and script import that turns a pasted script into balloons.

**Prompt**
```
Add lettering productivity tools.
- Reading order: auto-number panels and balloons following reading direction (ltr/rtl) with an overlay toggle; manual reorder by dragging numbers.
- Word count per balloon, per panel and per page; warn (configurable, e.g. > 25 words per balloon, > 210 per page) with a subtle badge in the sorter.
- Find & replace across the project (match case, whole word, regex), results list with jump-to.
- Spellcheck via the browser's native spellcheck in the text editor overlay.
- Script import: paste a script in a simple format ("PAGE 1 / PANEL 2 / CHARACTER: line / CAPTION: text / SFX: text") → creates pages/panels as needed (choosing a template by panel count) and places balloons in reading order inside the right panels with the character name stored on the balloon. Show a preview diff before applying.
```
**Commit:** `feat(lettering): add reading order, word counts, find and replace and script-to-balloons import`

**Notes:**
- Schema 10: pages have a `readingOrder` (hand-made panel and lettering orders, empty means automatic) and the project has `wordLimits` (25 words per balloon and 210 per page by default). Older projects get both on load. Duplicated pages keep their order with the new ids.
- Reading order (`src/core/lettering/order.ts`, pure): panels are read in rows in the reading direction; balloons and text belong to the panel they are attached to, or the one under their center, and are read in rows inside it. A hand-made order puts the items it lists first; new items follow in automatic order. SFX are not counted as lettering.
- Word counts: runs of letters and digits, with apostrophes and hyphens kept inside words. Counted per balloon, per panel and per page; the sorter shows a word badge on pages over a limit, the status bar shows the current page's words, the placement panel warns about long balloons. Limits are in Project settings.
- Find and replace (Lettering tools menu, Ctrl+F): match case, whole word and regular expressions (with $1 captures), across balloons, text and SFX in the whole comic. Results jump to the element; Replace replaces one match (refused if the text changed since), Replace all is one undo step.
- Spellcheck uses the browser's own spellcheck in the text editor.
- Script import (Lettering tools → Import script…): reads PAGE, PANEL (the description goes to the panel notes), NAME: words, NAME (WHISPER/THOUGHT/SHOUT/RADIO): words, CAPTION/NARRATION and SFX lines, with continued lines and balloon numbers. The preview lists, per script page, the target page, what it adds, the layout template it switches to when the page has too few panels (the smallest with enough panels) and the lettering it keeps; pages missing at the end of the chapter are added. Import is one undo step. Lettering is laid out inside the largest rectangle that fits each panel (`inscribedRect`), so diagonal panels keep their balloons: captions in the top corner on the reading side, dialogue stepping down and across, SFX low in the panel. Speaker names are stored on the balloons.
- The Page tab has a Lettering panel: words on the page against the limit, an overlay toggle for reading-order numbers on the canvas (also in the View menu), and the panel and lettering orders, reordered by dragging a number or with the arrow buttons, with "Back to automatic".

---

## Phase 7: Export, import and weight metrics

### 7.1 Offscreen renderer
- [x] **What it does:** Renders any page off-screen at the chosen DPI, with or without bleed and guides, in a Worker where possible. Used for exports and high-quality thumbnails.

**Prompt**
```
Build an export renderer in src/services/export.
- renderPage(pageId, { dpi, includeBleed, background: 'white'|'transparent', format }) → Blob. Builds a detached Konva stage from the document (reuse the canvas renderer's node builders), waits for fonts and full-resolution adjusted images, uses pixelRatio to hit the target DPI, and splits very large renders into tiles to stay under browser canvas limits.
- Thumbnail service now uses this renderer (low DPI) and regenerates lazily on page changes (debounced, idle callback).
- A deterministic render test: same document → identical PNG hash in Playwright.
```
**Commit:** `feat(export): add offscreen page renderer with DPI control, tiling and bleed options`

**Notes:**
- One set of page builders (`src/canvas/page.ts`: sheet, panels, elements, balloon links, panel clips) now serves both the editor renderer and the export renderer, so exports look exactly like the canvas.
- `PageRenderer` (`src/services/export/render.ts`): `renderCanvas(project, pageId, { dpi, includeBleed, transparent, tileSize, signal, onProgress })` and `renderPage(…, { format: 'png' | 'jpeg' | 'webp', quality })` → Blob. Before drawing it registers uploaded fonts, loads the web fonts and SFX glyph outlines the page uses, and draws the page twice off-screen so every image (then every adjusted copy) loads at full resolution. `measure()` gives the pixel size, whether it fits, and the highest DPI that does.
- Big renders are drawn in tiles (4096 px by default) on a small detached stage at pixel ratio 1 and copied into one output canvas, so memory stays at one full-size canvas. Browsers cap a canvas at 16384 px a side and 268 M pixels; bigger renders are refused with the highest DPI that fits (`src/core/export/size.ts`, pure and unit-tested). Tiled and single-tile renders match to within 10/255 on a few resampled image pixels.
- Transparent backgrounds leave out the page color (PNG and WebP; JPEG always has it). A browser that cannot write a format (WebP in Safari) gets a clear error.
- It runs on the main thread, yielding between tiles: Konva text and the uploaded fonts need the document, which a Worker does not have.
- Thumbnails: in the editor, `PageThumbnail` shows a raster image from this renderer (320 px wide, images decoded at most 1024 px) over the SVG sketch, which stays as the instant placeholder and for previews with other settings (project settings dialog, home screen). `ThumbnailService` queues changed pages and renders them one at a time when the browser is idle, 400 ms after the last change; the old image stays up until the new one is ready.
- Tests and agents can render through the dev hook `window.cbpmRender(pageId, options)`, which returns the size, type, byte count and SHA-256 of the file. The e2e test checks that the same document gives the same PNG hash, and that sizes, bleed, JPEG, tiling, the size limit and thumbnail updates behave.

### 7.2 Image export (PNG, JPG) to a chosen folder
- [x] **What it does:** Export a page, a selection, a chapter or the whole project as PNG or JPG into a folder you pick (remembered for next time), with file naming templates. Falls back to a ZIP download.

**Prompt**
```
Add the Export dialog (top bar button and Ctrl+E).
- Scope: current page, selected pages, chapter(s), whole project. Format: PNG, JPG (quality slider), WebP. DPI presets (72 screen, 150, 300 print, 600) or custom; include bleed; transparent background (PNG/WebP).
- Destination: "Choose folder…" with the File System Access API (showDirectoryPicker, readwrite); remember the handle per project in IndexedDB and re-request permission when needed; option to create a subfolder per chapter. Fallback (Firefox/Safari): a ZIP download built with JSZip in a Worker.
- File name template with tokens {project} {chapter} {chapterNo} {page} {pageNo} {title} {date}, live example shown, zero-padding option.
- Progress dialog with per-page progress, cancel, and a final summary (files, total size, folder) with "Open folder" hint.
- Export presets saved per project (e.g. "Web preview", "Print 300 DPI").
```
**Commit:** `feat(export): add PNG/JPG/WebP export for page, chapter or project to a chosen folder with naming templates`

**Notes:**
- Schema 11: projects have `exportPresets` (name and export settings: format, quality, DPI, bleed, transparency, name template, zero padding, chapter folders), saved with `export.savePreset` (same id or name replaces) and removed with `export.deletePreset`. "Web preview" (JPG, 150 DPI) and "Print 300 DPI" (PNG with bleed, chapter folders) are built in and not stored. Older projects get an empty list.
- The Export dialog (top bar button, Ctrl+E) picks the pages (current page, selected pages in the sorter, chosen chapters, or the whole comic), the format (PNG, JPG or WebP with quality), the resolution (72, 150, 300, 600 DPI or custom), bleed and transparency (PNG and WebP), and shows the pixel size per page; sizes over the browser's canvas limit are blocked with the highest DPI that fits.
- File names come from a template with {project} {chapter} {chapterNo} {page} {pageNo} {title} {date} (chips insert them at the cursor). Numbers can be zero-padded, names are made safe for every file system and numbered when two would clash, and the first names are shown as you type (`src/core/export/naming.ts` and `plan.ts`, unit-tested).
- Destination: in Chromium, a folder picked with the File System Access API. The handle is remembered per project in IndexedDB, permission is asked again when the browser has dropped it, and pages can go in a folder per chapter. Elsewhere, or by choice, the pages download as one ZIP built with JSZip in a Worker (images are stored, not recompressed). The dialog also remembers its last settings per project (outside the document and its undo history).
- While exporting, a progress bar shows which page is rendering, and Cancel stops after the current tile. The summary gives the file count, total size and destination, and lists pages that failed.
- The e2e test exports a chapter into a folder (the browser's private file system stands in for the picker), saves a preset, then downloads the whole comic as a ZIP and checks its contents.

### 7.3 PDF and CBZ export
- [x] **What it does:** Print-ready PDF (real page size, optional bleed and crop marks, spreads) and CBZ comic archives for comic readers.

**Prompt**
```
Add PDF and CBZ export using pdf-lib and JSZip in a Worker.
- PDF: page size in points from project settings, include bleed (sets TrimBox/BleedBox) and optional crop marks; embed each page render as JPEG (quality) or PNG (lossless) at chosen DPI; option for two-page spreads; document metadata (title, author); bookmarks/outline per chapter.
- CBZ: images in reading order with ComicInfo.xml (title, series, page count, chapter names), chapter subfolders optional.
- Both available in the Export dialog with the same scope/destination options and presets.
```
**Commit:** `feat(export): add print-ready PDF with bleed and crop marks plus CBZ comic archive export`

**Notes:**
- Schema 12: PDF and CBZ are export formats, and export settings (and saved presets) gained `pageImage` (pages stored as JPEG or PNG), `cropMarks`, `spreads`, `author` and `documentName` (the file name template, `{project}` by default). Older presets get the defaults, and so do the dialog's remembered settings.
- PDF (`src/core/export/pdf.ts` lays it out, pure and tested; pdf-lib builds it in a Worker): each sheet is the trim size in points; with bleed it grows by the bleed, and with crop marks by room for marks 2 mm outside the bleed. TrimBox and BleedBox are set. Facing pages put the first page alone as the cover and then pairs, the earlier page on the right in right-to-left projects; a spread keeps only its outer bleed (the images are cut at the fold) and gets fold marks. The document has title, author, creator and dates, and a bookmark per chapter that opens in the bookmarks panel.
- CBZ: the pages as `001.jpg`, `002.jpg`… in reading order (optionally in chapter folders), with a ComicInfo.xml: title, series, writer, date, page count, manga (right-to-left) flag, the cover, and each chapter's title as a bookmark on its first page.
- The Export dialog adds PDF and CBZ to the formats, with "Print PDF" (300 DPI, bleed, crop marks) and "Comic reader (CBZ)" (150 DPI JPEG) presets. For a single-file export the destination is a folder or a plain download, and the name field becomes the file name.
- Tests: unit tests for the layout (boxes, margins, marks, spreads, right-to-left, bookmarks), a real PDF built in Node and read back with pdf-lib (boxes, metadata, outline, byte-identical rebuilds), ComicInfo.xml, entry names and the migration. The e2e test downloads a PDF with spreads and a CBZ and checks both files.

### 7.4 Native .cbpm project files
- [x] **What it does:** Save and open whole projects, chapters or single pages as `.cbpm` files (ZIP of JSON plus assets). Import pages from another file into the current project, with schema migrations.

**Prompt**
```
Implement the native file format.
- .cbpm = ZIP: manifest.json (format version, app version, scope: project|chapters|pages, created), project.json (validated by Zod), assets/<hash>.<ext>, fonts/, thumbnails/ (optional, for previews).
- Export: whole project, selected chapters, or selected pages (only referenced assets included) to a chosen folder or download.
- Open: from the home screen ("Open file…"), drag-and-drop a .cbpm onto the app, and (Phase 8 PWA) file handler. Migrate older schemas; show a clear error for invalid files.
- Import into current project: pick a .cbpm containing pages/chapters → choose insertion point → ids are re-generated and assets deduplicated by hash.
- "Link project to a folder" (Chromium): autosave also writes project.cbpm into that folder, so the user has a real file on disk.
- Round-trip tests: export → import yields an equal document (modulo ids where re-generated).
```
**Commit:** `feat(files): add .cbpm native format with project/chapter/page export, import-merge and folder linking`

**Notes:**
- A `.cbpm` file is a ZIP with `manifest.json` (format, format version 1, app version, schema version, scope, creation time, name, page count, and the stored files by hash), `project.json`, `assets/<hash>.<ext>` and `fonts/<hash>.<ext>`. `src/core/files` describes the layout and cuts a project down to chosen chapters or pages: only their chapters, pages, images and uploaded fonts, plus the project's styles and settings. A whole project keeps everything, unused library images included. `writeCbpm` can add `thumbnails/cover.*`, but the app does not pass a cover yet.
- Saving: File menu (top bar) > "Save a copy as .cbpm…" opens the Export dialog on its new ".cbpm" tab, with the same page choices (current page, selected pages, chapters, whole comic) and destinations (folder or download). Images missing from storage are left out with a warning.
- Opening: "Open file…" on the home screen, or dropping a `.cbpm` on it, adds the file as a project. If the library already has that project id, the file gets a new id, so nothing is overwritten. Older schemas are migrated. A file that is not a `.cbpm`, comes from a newer version, or is damaged gets a message saying which. Files are judged by their contents, not their names. The PWA file handler comes with Phase 8.
- Importing: File > "Import pages from a file…", or dropping a `.cbpm` anywhere in the editor, opens "Import pages". There you pick chapters, then add them as new chapters at the end or put them into a chapter at a position. The new `project.importFile` command (one undo step) handles this:
  - Pages and their contents get new ids.
  - An image is reused when this comic already has the same file (same hash); otherwise it is added, with a new id if its id is taken.
  - Uploaded fonts the pages use come along, deduplicated by hash.
  - Linked text styles map by id, then by name, otherwise they are added.
  - Pages of another size are scaled to this comic's page size, and the dialog warns about it first.
- Folder link (Chromium): File > "Link to a folder…". After each autosave (3 s later, one write at a time), the whole project is also written as `<name>.cbpm` into that folder. The link is remembered per project. When the browser forgets the permission, writing pauses, and the status bar chip asks for a click to allow it again. The chip also shows the file and writes it on click. "Unlink folder" stops it.
- Tests:
  - Unit, `.cbpm` files: a round trip (an equal document, the files, the cover), what chapter files keep, missing images, a schema-11 file migrated, and each error kind.
  - Unit, import command: imported pages equal the originals apart from ids; reuse of images, fonts and styles; a clashing image id; inserting at a position with scaling; no pages; undo.
  - E2E: saves a comic as a download, opens it from the home screen, and imports one of its chapters into the opened copy (the image is not added twice). A second test checks that a broken file gets a clear message.

### 7.5 Weight dashboard
- [x] **What it does:** Shows how heavy the comic is: total and per page/chapter/asset sizes, estimated export sizes for each format and DPI, browser storage quota, and one-click suggestions for making it smaller.

**Prompt**
```
Build the Weight dashboard.
- Status bar chip: total project size (JSON + unique assets) with a color state; click opens the dashboard drawer.
- Dashboard: donut/bar breakdown by chapter and by page; top 10 heaviest assets with thumbnails and where they are used; unused assets; duplicate-looking assets (same dimensions + similar perceptual hash).
- Export estimates table: .cbpm, PNG, JPG (q=0.9), PDF, CBZ at 150 and 300 DPI (and the user's export preset). Calibrate by rendering a sample of pages at low resolution, compressing, and extrapolating by pixel count; cache per page content hash; mark values as "≈".
- Browser storage: navigator.storage.estimate() usage vs quota meter, persistence status.
- Suggestions with one-click actions: downscale oversized images to the DPI they are used at, remove unused assets, convert opaque PNGs to JPG, bake heavy adjustment stacks. Each shows the expected saving.
- Per-page weight badge in the sorter (from 1.3) now shows real numbers.
- Follow the dataviz guidance: accessible palette, readable in both themes.
```
**Commit:** `feat(metrics): add weight dashboard with size breakdowns, export size estimates, quota meter and optimizations`

**Notes:**
- `src/core/metrics` (pure, unit-tested) measures the comic:
  - The total is the document's JSON plus each stored image and uploaded font counted once by hash.
  - Each page's size is its own data plus its share of the images it shows (an image on three pages counts a third on each). A chapter's size is the sum of its pages.
  - It lists images heaviest first, marks copies of the same file, and finds unused images.
  - Levels: heavy from 200 MB, very heavy from 1 GB.
- The status bar chip now shows that real total, with a warning icon and label when the comic is heavy. Clicking it opens the "Comic weight" drawer on the right of the canvas. The page sorter's per-page badge now shows real sizes, with the data/images split on hover.
- The drawer contains:
  - The total as a hero figure, and a tall segmented bar for images / fonts / pages and settings (categorical slots 1–3, checked with the dataviz validator against both themes' surfaces, with a legend and figures).
  - By-chapter and by-page bars in one hue. Clicking a page row opens that page.
  - The 10 heaviest images, with thumbnail, size, type and the pages that use them, plus the unused total.
  - Look-alike images: same pixel size and a 64-bit difference hash at most 6 bits apart.
  - An export-size table and a browser storage meter, described next.
- Export sizes ("≈"): up to four sample pages are rendered at 24 and 48 DPI and saved as PNG and JPEG (90%). A curve `bytes = a·pixels^k` is fitted through the two sizes and extrapolated. Samples are cached per page content (page data, page size, image hashes, fonts).
  - Rows: PNG, JPG, PDF and CBZ at 150 and 300 DPI, the .cbpm file, and the dialog's last export settings.
  - On the test comic the estimates were within about 25% of real renders.
- Browser storage: usage against quota on a meter, the persistence status, and a button to ask the browser to keep storage.
- "Make it lighter" offers one-click fixes, each undoable, with the expected saving:
  - Remove unused images.
  - Downscale oversized images, reusing 4.1's sizing.
  - Convert opaque PNGs to JPG at 92%, a new `asset.replace` reason. Suggested when the estimate saves at least 30% and 200 KB, and kept only if the file actually gets smaller.
  - Bake adjustment stacks of 4 or more. This saves drawing and export time, not space.
- Tests: unit tests for the weights, UTF-8 sizes, levels, content keys, each suggestion, look-alike grouping and the estimate math; an e2e test opens the dashboard, waits for the estimates, removes an unused image and opens a page from its row.

### ★ v1.0 milestone
The full human workflow works, from idea, story organization, layout, art and lettering through to print-ready PDF or web images in a chosen folder, with saved, reopenable projects.

---

## Phase 8: Bells and whistles

### 8.1 Command palette, shortcuts and onboarding
- [x] **What it does:** Ctrl+K command palette, a full shortcut set with a cheat sheet, contextual tips and a short first-run tour.

**Prompt**
```
Add discoverability features.
- Command palette (Ctrl+K): fuzzy search over all actions (from the command/action registry), pages ("go to page 12"), chapters, templates, assets; shows shortcuts; recent actions first.
- Central keyboard shortcut map (rebindable, stored in settings) and a cheat-sheet overlay (? key), grouped by tool.
- Contextual hints in the status bar for the active tool ("Tab: switch split direction, Shift: keep angle").
- First-run interactive tour (5–7 steps) on a sample project; a "Sample comic" project available from the home screen that shows off layouts, balloons and effects.
```
**Commit:** `feat(ux): add command palette, rebindable shortcuts with cheat sheet, tool hints and onboarding tour`

### 8.2 Views: spreads, reader and onion skin
- [x] **What it does:** Facing-page spread view, a full-screen reader mode to preview the comic as a reader would, and an onion skin of the previous page.

**Prompt**
```
Add viewing modes.
- Spread view: show pages as facing pairs (respecting reading direction and "first page is right-hand" setting) with editing still possible on either page; optional two-page spread panels across the gutter (one layout spanning both pages, exported split).
- Reader mode (F5): full-screen, keyboard/swipe navigation, single or double page, guided view that zooms panel by panel in reading order.
- Onion skin: faint overlay of the previous/next page for continuity.
- Chapter overview zoom in the canvas: see all pages of a chapter side by side.
```
**Commit:** `feat(views): add spread view, reader mode with guided panel view and onion skin`

**Notes:** Done except the optional two-page spread panels (one layout spanning both pages across the gutter, exported split). That needs a layout model that spans pages and is deferred; it is not scheduled yet. Spreads start where the new project setting says (page 1 alone, or pairs from page 1), which the print PDF spreads now follow too (schema 13).

### 8.3 Comic FX
- [x] **What it does:** Comic effects: speed lines and focus lines, halftone/screentone fills, panel drop shadows and paper textures. Gradient fills are in 8.7.

**Prompt**
```
Add comic effect generators (as elements or panel fills, all vector or procedural so they scale):
- Focus lines (radial, with center point handle, density, thickness variation, inner clear radius) and speed lines (parallel, angle, taper), clipped to a panel or free.
- Halftone/screentone: dot, line and noise patterns with LPI, angle and value; as a fill for panels/shapes or as an adjustment ("halftone this image").
- Panel drop shadow; paper texture overlay (procedural noise) with blend mode. (Gradient fills moved to 8.7.)
- Effects presets gallery.
```
**Commit:** `feat(fx): add focus and speed lines, halftone screentones, shadows and paper textures`

**Notes:** Focus/speed lines and paper textures are a new `fx` element (clipped to a panel, following it when the layout changes); screentones are a `tone` fill for panels and shapes; halftone is an image adjustment (CPU and WebGL); panels gained drop shadows (schema 14). The effects gallery is in the toolbar (Shift+F). Agents use `fx.add`, `fx.update`, and `layout.updatePanels` / `shape.update` for tones and shadows.

### 8.4 History panel and snapshots
- [x] **What it does:** A visual undo history, named snapshots (versions) you can preview and restore, and crash recovery.

**Prompt**
```
Add history and versioning.
- History panel listing labelled undo steps with source icons (ui/api/agent); click to jump.
- Snapshots: "Save version…" with a name and auto-snapshots (every 30 min of active editing, and before destructive operations like template apply, settings change, script import, agent sessions); list with thumbnails and dates; preview read-only; restore (as a new undoable change) or export as .cbpm; retention policy setting.
- Crash recovery prompt on startup if the pending slot is newer than the saved project.
```
**Commit:** `feat(history): add history panel, named and automatic snapshots and crash recovery`

**Notes:** The History tab in the inspector lists undo steps (newest first, undone ones in italics) with an icon for who made them; clicking one undoes or redoes to it (`DocumentStore.jumpTo`). Versions live in their own IndexedDB table (database version 3) with a cover thumbnail; they are kept with the project's images, deleted and restored with it. Automatic versions are taken after 30 minutes of active editing (idle pauses over 2 minutes don't count), before `layout.applyTemplate`, `settings.update`, `script.import`, `project.importFile` and `project.restore`, and when an agent starts working after 10 quiet minutes; the retention setting prunes only automatic ones. Restoring is the `project.restore` command (one undo step). After a crash (no normal page exit recorded) the editor asks whether to recover the unsaved copy or open the saved one, and keeps the other as a version; a plain reload or tab close mid-save keeps the unsaved copy without asking. "Save version…" is in the File menu and palette (Ctrl+Alt+S).

### 8.5 PWA, file handling and performance
- [x] **What it does:** Installable offline app that opens `.cbpm` files by double-click, with performance work for large projects.

**Prompt**
```
Make the app installable and fast.
- PWA via vite-plugin-pwa: offline caching of app shell and fonts, manifest with icons, file_handlers for .cbpm (launchQueue consumer), update-available toast.
- Performance: render only the visible page; image textures at screen resolution with mipmap-like levels; workers for thumbnails/export/imaging; memory cap on the image cache with LRU eviction; measure with a generated 300-page project with 2,000 images and keep interactions under 16 ms per frame on the active page.
- Add a hidden ?perf overlay with FPS, cache sizes and render times.
```
**Commit:** `feat(app): add PWA install with .cbpm file handling and performance work for large projects`

**Notes:** vite-plugin-pwa precaches the app shell, workers and bundled fonts (about 5 MB); production builds register the service worker and show a "new version" toast with Reload. The manifest's `file_handlers` open `.cbpm` files through `launchQueue` (Chrome and Edge, installed app). Icons are rendered from the favicon by `tools/icons/render-icons.mjs`. Performance: the canvas already draws only the current page; it now decodes images at the detail level the screen needs (2560 px halving down to 256 px), and decoded images live in a memory-capped LRU (`@core/perf`, 384 MB on the canvas, 96 MB for thumbnails) that never evicts images of the page being drawn. Page thumbnails draw nothing until scrolled near. `?perf` shows an overlay with FPS, draw times and cache sizes. `npm run perf` generates a 300-page, 2,000-image project and measures it: divider drag and panning keep frame p95 at one 60 Hz vsync (16.7 ms), canvas draw p95 under 1 ms, opening takes about 0.6 s. Thumbnails still render on the main thread in idle time (Konva needs the DOM); imaging, PDF, ZIP and image import already run in workers.

### 8.6 Internationalization and accessibility
- [x] **What it does:** English and Spanish interface, keyboard-complete workflows and screen-reader labels.

**Prompt**
```
Add i18n and accessibility.
- i18n with a tiny typed message catalog (en, es to start), language switcher in settings, number/unit formatting per locale.
- Audit with axe in Playwright: no critical violations; every tool usable by keyboard (e.g. select panel with Tab, move dividers with arrows); visible focus; aria-live announcements for undo/redo and saves.
- High-contrast theme variant.
```
**Commit:** `feat(i18n): add English/Spanish localization, keyboard-complete workflows and a11y audit`

**Notes:** The English text is the message key; the Spanish catalog is `src/ui/i18n/es.ts` (loaded only when needed). Markup uses `tr('…', args)`, where a missing translation is a type error; text built in scripts and the core (command names, toasts, errors, presets) stays English there and goes through `tx()` when shown. `tools/i18n/messages.mjs` finds that text for `tests/unit/ui/i18n.test.ts`, so a new message without Spanish fails the tests. The app starts in the browser's language; App settings (home screen, File menu, palette) has Language and Theme (dark, light, high contrast). Dates, sizes and fields follow the language, including decimal commas. On the canvas, Tab goes through panels, elements and dividers, and arrows nudge elements or move a divider. With a drawing tool, or after C, the arrows move a keyboard pointer: Enter clicks, Space starts and ends a drag, Tab jumps to nodes and handles. A live region announces undo, redo, saves and what Tab selects. axe runs in Playwright on the home screen, editor, palette, dialogs and storyboard in the three themes with no serious or critical problems; that raised the contrast of secondary text and darkened the light theme's accent. Comic content, agent-facing errors and the developer overlays stay in English.

### 8.7 Gradient fills everywhere
- [x] **What it does:** Like PowerPoint's shape fill: any background (page, panel, free shape, frame shape, text box, balloon, SFX) can be a solid color or a gradient, from one shared fill picker. Gradients can be linear or radial, with any number of color stops, each with its own position and transparency.

**Prompt**
```
Generalize gradient fills and give every fill the same picker.
- Model: replace the two-color gradient in Fill with { type: 'gradient', kind: 'linear' | 'radial', stops: [{ offset, color }] (2–8 stops, offsets sorted 0–1, colors with alpha), angle (linear, degrees), center and radius (radial, normalized to the box, default centered) }. Migrate existing two-color gradients (from, to, angle) in a schema migration, and keep SFX gradient stops working.
- Where it applies: page background, layout panels, free shapes (including frame shapes), text boxes, balloons and SFX fills. Gradients are relative to the element's box, so they follow resizing and reshaping.
- Shared FillPicker component in the inspector with tabs None / Solid / Gradient / Image. The gradient editor is a bar with draggable stops, click to add a stop, Delete to remove one, a color picker per stop, angle dial, reverse and swap buttons, and a canvas handle for radial center and radius.
- Presets: a built-in set of gradients plus project-level saved gradients (same idea as text styles).
- Rendering: canvas, thumbnails and the export renderer draw the same gradient (Konva linear and radial gradients).
- Commands: one generic `fill.set` command with a Zod payload for every target kind; a drag on a stop is one undo step.
- Tests: unit tests for stop validation, migration of the old two-color gradient and offset ordering; a pixel test that a page background gradient renders the same in the export; e2e: set a panel and a page background to gradients and check them in the export.
```
**Commit:** `feat(fill): add linear and radial gradient fills with color stops and transparency for every background`

**Notes:** Schema 15: one `Gradient` (linear or radial, 2–8 stops with alpha, angle, center, radius) replaces the old two-color gradient and the SFX stops, text boxes gain a background `fill`, and the project keeps saved `gradients`. The math and the 12 built-in presets are in `@core/fill`; `src/canvas/gradient.ts` draws them for the editor, export and raster thumbnails, and the SVG sketch uses the same geometry. A radius of 1 reaches the corners of the box from its middle. Agents use `fill.set` (any mix of `background`, `panel` and `element` targets) and `gradient.add` / `rename` / `remove`. The shared `FillPicker` replaces the old fill controls for panels, shapes, text boxes, balloons, SFX (image = tiled pattern) and the page, and also has a Tone tab for screentones; solid colors can be translucent too. With a radial gradient open, its center and radius can be dragged on the page. Merge keys containing `drag:` make a whole pointer drag one undo step however long it pauses. Balloons with a translucent fill are drawn in layers so the outline's inner half never shows through; the bridge between linked balloons still assumes an opaque fill. Transparent exports leave out page colors and gradients.

### 8.8 Transparency gradients on image fills
- [x] **What it does:** Fade an image that is the background of a shape, a panel or the page from opaque to transparent along a gradient, the way PowerPoint fades a picture's transparency, plus a flat transparency slider.

**Prompt**
```
Add a transparency mask to image fills.
- ImageFill gains an optional `transparency`: { opacity: 0–1 } for a flat value, and/or `fade`: { kind: 'linear' | 'radial', stops: [{ offset, alpha: 0–1 }], angle, center, radius }. Only alpha changes; the asset is never altered.
- Editor: under Image in the fill picker, a Transparency section with the same stop bar as 8.7 (alpha instead of color), a slider, and presets: fade from bottom, fade from top, fade from edges (radial vignette), fade from left and right. Reverse button.
- Drawing: the image is drawn to an offscreen canvas with the mask applied (destination-in), after the Phase 5 adjustments and the crop framing, and the result is cached per asset, adjustments, framing and mask. Export and thumbnails use the same path.
- Works on frame shapes, free shapes with image fills, layout panels and the page background.
- Undo, autosave and .cbpm round trips keep the mask; the mask is part of the document, not of the asset.
- Tests: unit tests for stop interpolation and clamping, and for the flat opacity combined with the fade; a pixel test that the top and bottom of a faded image have the expected alpha in the export; e2e: fade an image in a frame shape and check the result in the preview.
```
**Commit:** `feat(fill): add transparency gradients and opacity for image fills on shapes, panels and backgrounds`

**Notes:** `ImageFill` already had a flat `opacity`, so it stays the only opacity and the new optional field is just `fade` (no new schema version; files without it are unchanged). Fade math and the four presets are in `@core/fill/fade.ts`, sharing the gradient geometry of 8.7. `image.updateFill` takes `fade` in its patch (null removes it) and `fill.set` takes whole image fills. `paintImageFill` applies the mask, so panels, shapes, balloons, the page background, floating images, thumbnails and exports all fade the same way; the editor keeps masked copies in `FadeCache` (`src/canvas/fade.ts`), and exports mask as they draw. The fade belongs to the frame, not the picture: cropping moves the image under it. The controls are under Image in the fill picker when one item is selected, and in the image inspector for floating images. An image in a balloon covers the body, not the tail (as before).

---

## Phase 9: AI agent interface

> Because every action is already a command (0.4), this phase only exposes what exists. An agent works on the same document you see, its changes appear live, and you can undo them like any other edit.

### 9.1 Typed automation API and scripting console
- [x] **What it does:** A documented `window.cbpm` API (queries and actions) over the command engine, JSON Schema of the document, and an in-app scripting console.

**Prompt**
```
Build src/core/api: a typed facade used by the UI, a console, and the MCP bridge.
- Queries: listProjects, getProject(outline only), getPage(id, detail level), findElements(filter), getSelection, getSettings, describeLayout(pageId) (panels with ids, polygons in mm, reading order, contents summary).
- Actions (each = one or more commands, one undo step, source tagged): createProject, addChapter, addPages, applyTemplate, splitPanel(panelId, direction, ratio | angle), addDivider(points), moveNode, mergePanels, setPanelImage(panelId, assetId | dataUrl | url), addAsset, setImageFill transform, addAdjustment, addText, addBalloon(kind, text, panelId, containment, tailTarget), groupElements, setPageNotes/tags, exportPages(options), renderPagePreview(pageId, dpi) → PNG data URL.
- All inputs validated with Zod; errors are structured {code, message, hint}.
- Generate JSON Schema for the document and every API method (zod-to-json-schema) into docs/agent/ at build time.
- Expose as window.cbpm in the app (dev and prod, documented), plus a Console drawer (Ctrl+`) with a JS REPL bound to the API, history and examples.
- Docs: docs/agent/README.md with concepts (mm units, live area, panels vs elements, containment) and examples.
```
**Commit:** `feat(api): add typed automation API with JSON Schema docs and in-app scripting console`

**Notes:** The API is one registry of methods (`src/core/api/methods`): each has a Zod input, a summary and a `query`, `action` or `app` kind. `createApi(host)` turns it into typed calls, and the host supplies what depends on where it runs (the open document, storing images, drawing, exporting), so the console, CLI, MCP server and assistant share the same methods. Actions run in a transaction, so each is one undo step; `api.batch` runs several as one step, and a step can use an earlier one's result as `"$name.path"`. Ids are enough to find things: no method asks for both a page and a panel. Beyond the list above there are `updatePanels`, `setFill`, `addSfx`, `addShape`, `addImage`, `updateElement`, `updateSettings`, undo/redo, and `runCommand` + `describeCommand` for any low-level command. Balloons and text given a panel are placed in the next free spot in reading order (`@core/lettering/place.ts`). `npm run docs:api` (part of the build) writes `docs/agent/REFERENCE.md`, `api.schema.json` and `document.schema.json` with Zod's own JSON Schema export; a unit test fails when they are out of date and runs every example in the guide and the console. The console opens with Ctrl+` (the key above Tab on any layout), Help or the palette; variables and `_` (the last result) stay between runs.

### 9.2 Headless CLI
- [x] **What it does:** A Node command-line tool that uses the same core to inspect, validate and modify `.cbpm` files without opening the browser.

**Prompt**
```
Create tools/cli (Node, TypeScript, built with tsup), reusing src/core (no DOM).
- Commands: info <file> (outline + weight), validate <file>, apply <file> <ops.json> (a list of API actions, executed transactionally, writes a new file), new <file> --preset us-comic --chapters 3 --pages 22, add-asset <file> <image>, templates (list).
- Rendering is not available headless in this step (that needs a browser); `render` prints a hint to use the bridge.
- Tests run the CLI against fixture files.
```
**Commit:** `feat(cli): add headless CLI to inspect, validate and modify .cbpm files using the shared core`

**Notes:** The program is `comic` (`npm run build:tools`, then `node tools/cli/dist/index.js` or `npm link`): `info`, `validate`, `apply`, `query`, `new`, `add-asset`, `templates`, `methods`, and `render`, which only explains that drawing needs the browser. `apply` runs the list through `api.batch`, so it is all or nothing, and writes `<name>-edited.cbpm` unless told otherwise; files are written beside the target and renamed when complete. `validate` checks references, layouts, and that every stored file is there and matches its hash. `tools/shared` holds what the MCP server's file mode also needs: `CbpmDocument` (a `.cbpm` opened in Node with the API on top) and an image header reader for PNG, JPG, GIF and WebP (no SVG: it has to be drawn). Node has no font metrics, so text is measured with the approximate widths; with Comic Neue that comes out a few percent wide, up to about 15 % for bold capitals. Tests run the commands on `tests/fixtures/sample.cbpm` and once as the bundled program. tsup bundles everything into one file per tool; `npm run check` also type-checks `tools/`.

### 9.3 MCP server and live bridge
- [x] **What it does:** A local MCP server that any MCP-capable AI agent can connect to. In **live mode** it drives the open app through a paired WebSocket, so you watch changes happen and can undo them. In **file mode** it edits `.cbpm` files on disk.

**Prompt**
```
Create tools/mcp-server with @modelcontextprotocol/sdk (stdio transport) in TypeScript.
- Live mode: the server also listens on ws://127.0.0.1:<port>; the app has "Connect AI agent" in the top bar that shows a one-time pairing code; only paired, localhost connections are accepted; the app shows an "Agent connected" indicator and highlights elements the agent changes; a "Pause agent" button rejects further commands.
- File mode: operate on a .cbpm path via the shared core (same tools minus rendering).
- Tools (thin wrappers over the 9.1 API, JSON-schema'd, descriptive): list_projects, open_project, get_project_outline, get_page, describe_layout, create_pages, apply_layout_template, split_panel, add_divider, move_node, merge_panels, import_image (from a local path), set_panel_image, adjust_image, add_text, add_balloon, set_page_notes, group_elements, undo, export (pages, format, folder), render_page_preview (returns an image so vision-capable agents can check their work).
- Resources: document JSON Schema, agent guide (docs/agent/README.md), template catalog.
- Every agent session starts with an automatic snapshot; all agent commands are tagged source 'agent' in history.
- README with config snippets for MCP clients (e.g. Claude Code: `claude mcp add comic-panels -- node tools/mcp-server/dist/index.js`).
- Integration test: spawn the server in file mode, call tools, verify the resulting file.
```
**Commit:** `feat(mcp): add MCP server with paired live bridge to the app and headless file mode`

**Notes:** `tools/mcp-server` offers 52 tools: one per API method under a snake_case name (`tools.ts` maps them, and renames methods inside descriptions and errors), plus `connect_app`, `connection_status`, `open_project`, `create_project`, `run_batch` and `export`. Input schemas are the API's own JSON Schemas. `src/core/bridge` has what both sides share: the message schemas, the pairing and `pageChanges` (which panels and elements a change touched). **Pairing:** the server listens on the first free port of 17870–17874 and the app tries them all while its dialog is open; each side proves it knows the code with an HMAC over both nonces, so the code is never sent, and five wrong tries make a new one. Only `localhost` origins (or `--origin`) are accepted. After a reload the app comes back with a key from `sessionStorage`. **App:** `src/ui/agent` (`AgentLink`, dialog, status bar chip with Pause, outlines that fade), and it opens the page the agent changes unless you turn that off or are typing or cropping. The agent's `undo` stops at a step somebody else made (`undo({ onlyMine })` in the API). Images given as paths are sent as `data:` URLs. **File mode** saves after every change, keeps a copy from before the session beside the file, and refuses to overwrite a file another program changed. There, a "version" is that copy, because versions live in the browser and not in `.cbpm` files. Tests: the built server over stdio in file mode, a fake app for the protocol, and an e2e test that pairs the real server with the real app.

### 9.4 Declarative page spec (page DSL)
- [x] **What it does:** A compact JSON format describing a page (rows, columns, ratios, panel contents, balloons with speakers) that compiles into a real layout. Agents and power users can produce whole pages in one call.

**Prompt**
```
Add a declarative page spec.
- Schema (Zod + JSON Schema): { template? | rows: [{ height: ratio, panels: [{ width: ratio, description?, image?, balloons?: [{ kind, speaker?, text, containment?, position?: 'top-left'|... }] }] }], gutter?, bleedPanels? }, plus an advanced form that accepts raw dividers.
- compilePageSpec(spec, settings) → LayoutGraph + elements; decompilePage(page) → spec (for agents to read pages compactly).
- API action applyPageSpec(pageId, spec) and MCP tool apply_page_spec; panel descriptions stored as panel notes (visible as placeholder text in empty panels; useful for thumbnailing/storyboarding).
- "Paste page spec" in the app for power users.
- Tests: compile → decompile round-trip for all built-in templates.
```
**Commit:** `feat(api): add declarative page spec that compiles to layouts, balloons and panel notes`

**Notes:** The format lives in `src/core/spec` and compiles to one command (`page.applySpec`), so a whole page is one undo step. A page is described by `rows` with height and width ratios, a `template`, or `dividers` for slanted layouts; a spec with only `panels` keeps the layout. Whatever an entry leaves out stays as the panel in that place had it, and `image: null` empties a panel. Decompiling picks rows when the layout is a grid of rows and dividers otherwise; all 20 templates and random layouts come back the same in both reading directions. Divider ends are matched exactly first and loosely (up to 2% of the page) only when nothing fits, so lines written by eye still join. Descriptions are the panels' notes, editable in the panel inspector and shown in empty panels on the canvas, never in exports. Styling and exact balloon positions are not part of a spec. MCP tools: `get_page_spec` and `apply_page_spec`. In the app: Lettering tools → Paste page spec…

### 9.5 Optional: in-app AI assistant
- [x] **What it does:** A chat panel inside the app ("lay out page 3 as a five-panel action sequence", "letter this script"). It runs through the local bridge so your API key never reaches the browser.

**Prompt**
```
Add an optional assistant panel that talks to Claude through the local bridge from 9.3 (the browser never sees credentials).
- In tools/mcp-server add an /assistant WebSocket channel. The bridge uses the official TypeScript SDK (@anthropic-ai/sdk) with model "claude-opus-5-5", adaptive thinking ({ type: "adaptive" }), streaming, and the SDK's beta Tool Runner with betaZodTool tools that wrap the same 9.1 API actions (reuse the Zod schemas). Handle stop_reason "refusal" and errors with the SDK's typed exception classes. Check the claude-api skill / official SDK docs for exact signatures before writing code.
- Credentials come from the bridge machine: `ant auth login` or ANTHROPIC_API_KEY; the panel shows "Assistant unavailable" with setup instructions otherwise.
- Panel UI: chat with streaming text, tool-call chips ("Split panel 2 at 40%") that link to the changed element, Stop button, and "Undo all assistant changes" (reverts to the session snapshot).
- The assistant receives the page outline (describe_layout / decompiled page spec) and can request render_page_preview images to check its work.
- Off by default; clearly labelled as sending page content to the API when enabled.
```
**Commit:** `feat(assistant): add optional in-app AI assistant through the local bridge using the shared tool API`

**Notes:** The assistant is a second mode of the 9.3 program: `npm run assistant` builds it and runs `--assistant`, with the SDK's beta Tool Runner and `betaZodTool` tools made from the same registry (43 methods plus `run_batch`). It stays inside the open comic: no other comics, exports, file or web images, or raw commands; the app checks this again on its side. Pairing is reversed: the terminal shows the one-time code and the person types it in the app. Every request sends the page on screen and the selection; `render_page_preview` pictures are limited to 1500 px. The panel takes the inspector's place: streamed text, a line for each change that shows it on the page, Stop, New chat and "Undo all assistant changes" (one undoable step back to before its first change; it asks first if you changed something since). Refusals use the API's server-side fallback, and a request the API did not take goes back in the box. Changes are marked "Assistant" in the history. Tested against a stand-in for the Claude API, not the real one. Left out: chats are not saved, and there is no model picker.

---

## Phase 10: Quality and release

### 10.1 End-to-end and visual regression tests
- [x] **What it does:** Playwright tests for the main workflows and screenshot comparisons of rendered pages, run in CI.

**Prompt**
```
Strengthen automated testing.
- Playwright E2E for golden paths: create project → add chapter/pages → apply template → split and drag dividers → drop image → crop → add balloon (contain) → reshape panel → balloon stays inside → export PNG (fallback zip) → re-open .cbpm and compare.
- Visual regression: render fixture pages (all templates, all balloon kinds, all adjustments) and compare to baselines with a small threshold.
- GitHub Actions workflow: install, check, lint, unit, e2e (chromium + firefox), upload report on failure.
```
**Commit:** `test: add end-to-end golden paths, visual regression suite and CI workflow`

**Notes:** `tests/e2e/golden.spec.ts` makes a comic through the interface (chapter, pages, template, split, divider, dropped image, crop, contained balloon, smaller panel), exports it as a ZIP without folder access, and checks that its `.cbpm` opens as the same document and renders the same picture. `npm run visual` draws the 20 templates, 8 balloon kinds, 18 adjustments and the sample comic with the export renderer and compares them with `tests/visual/baselines`; line art may differ by 40 pixels, so a balloon moved by 1 mm fails. The baselines come from Edge on Windows and CI compares them on a Windows runner. `.github/workflows/ci.yml` runs everything on pull requests and on `main`. Firefox covers the main workflows but has not been run yet, so its job reports without blocking. The suite found a bug, now fixed: a balloon added before its comic font had loaded was sized for a fallback font.

### 10.2 Performance and robustness pass
- [x] **What it does:** Stress tests, memory checks, error boundaries and graceful handling when storage runs out.

**Prompt**
```
Do a robustness pass.
- Generated stress project (300 pages, 2,000 images): profile load time, page switch time, autosave time; fix hotspots; document results in docs/perf.md.
- Error boundaries around canvas and dialogs with "Report details" (copy JSON) and recovery options.
- Handle QuotaExceededError on save: show the weight dashboard with suggestions, offer .cbpm export immediately.
- Fuzz the layout engine with random node drags for 10k iterations: no exceptions, always valid faces.
```
**Commit:** `perf: profile large projects, add error boundaries, quota handling and layout fuzzing`

**Notes:** `npm run perf` now also measures editing once per frame, saves and loads; `docs/perf.md` has the results and what changed. Recovery copies no longer queue up (1.7 s of blocking in 3 s of slider movement down to 0.2 s) and a save no longer reads the old copy back. Every part of the editor and every dialog has an error boundary (`src/ui/errors`) with Try again, undo or save-a-copy buttons, and report details to copy; failures in the background show a message with the same details. When the browser refuses to store more, the weight dashboard opens with a notice, a one-click `.cbpm` copy that does not touch storage, and the suggestions; leaving the page asks first. Files nothing uses are now deleted from the home screen (before, deleting a comic freed no space). The layout fuzz test makes 10,000 random edits and found one bug, fixed. A failing view no longer stops autosave from hearing about a change.

### 10.3 Documentation
- [x] **What it does:** User guide, agent guide and a polished README with screenshots and GIFs.

**Prompt**
```
Write documentation.
- docs/user-guide.md: getting started, page format and padding, splits vs lines and nodes, templates, images and crop mode, image editor (color to transparent, selective color), lettering and containment, grouping, export and weight dashboard, shortcuts.
- docs/agent/README.md: finalize (API reference generated from schemas, MCP setup, page spec examples, best practices for agents).
- README.md: hero screenshot, feature list, quick start, browser support table (File System Access in Chromium; fallbacks elsewhere), license.
- Capture screenshots/GIFs with Playwright scripts so they can be regenerated.
```
**Commit:** `docs: add user guide, agent guide and README with screenshots`

**Notes:** `docs/user-guide.md` and `README.md` use 14 pictures that `npm run docs:images` takes from the app (`tests/docs`, with art drawn for this project in `art.ts`, so it can be published). The moving one is an animated PNG rather than a GIF: it keeps the colors, and every current browser and GitHub play it. `tests/unit/docs.test.ts` checks that links, headings and pictures exist, that every picture is used, and that the guide's shortcut tables match the keymap; the examples in the agent guide were already run by a test. The license is GPL-3.0 (`LICENSE`). Only Chrome and Edge are marked as tested in the README, because Firefox and Safari have not been tried. Writing the guide turned up three menu entries still marked as coming in a later phase (starting a comic from a layout template, exporting a chapter from its menu, saving a comic as `.cbpm` from its card); they work now, in a commit of their own.

### 10.4 Deployment and release
- [x] **What it does:** Publishes the static app (for example on GitHub Pages), versions releases and adds a changelog.

**Prompt**
```
Set up releases.
- GitHub Actions: build and deploy the static site to GitHub Pages on tags; correct base path; PWA works from the deployed URL.
- Versioning with changesets or standard-version; CHANGELOG.md generated from Conventional Commits; app version shown in About dialog and written into .cbpm manifests.
- Package the MCP server as an npm-runnable bin (npx) with its own README.
```
**Commit:** `ci: add GitHub Pages deployment, versioned releases and changelog`

**Notes:** The app is used locally, so there is no release workflow. A test site for trying it out is published on GitHub Pages from `main` (`.github/workflows/pages.yml`), built for its folder (`BASE_PATH`); `npm run e2e:dist` tests that build before it goes out: it loads, installs and works offline. The version lives in `package.json`; `src/core/version.ts` passes it to the About dialog, `.cbpm` manifests, error reports and the MCP server. `npm run release` (commit-and-tag-version, the maintained successor of standard-version) raises it in the three package files, writes `CHANGELOG.md` and tags; the first version has not been made yet (`docs/releasing.md`). `npm run pack:mcp` packs the MCP server for `npx`; it is not published to npm. The licenses of the bundled libraries and fonts travel with the app (`licenses.txt`) and the tools (`THIRD-PARTY-LICENSES.txt`).

Added afterwards on request: 33 more fonts (44 in all, 24 for horror), grouped and searchable by mood in the font list.

---

## 7. Requirement coverage

| Your requirement | Where |
|---|---|
| Human interface and AI agent interface | 0.2, 0.4 (shared commands), 9.1–9.5 |
| Multiple pages, PowerPoint-like, grouped into chapters | 1.3, 1.5, 8.2 |
| Store projects (chapters with pages) and reopen them | 1.1, 1.2, 7.4 |
| Page width/height plus permanent top/bottom padding for all pages | 0.3, 1.2, 1.4 |
| Divide the page with shapes and lines | 3.1–3.3 |
| Shapes keep padding between them, adjusting one reshapes the other | 3.2 (linked dividers, constant gutter) |
| Lines with nodes that stay connected (anchors, corners) | 3.1, 3.3 |
| Free shapes above or below | 3.6, 2.2 (z-order/layers) |
| Image in any space (including background), cover fit, then move/resize | 4.2 |
| PNG with transparency in panels and floating shapes | 4.1, 4.3 |
| Make a picked color transparent | 5.2 |
| Contrast, brightness, saturation, coloring | 5.1, 5.4 |
| Show only one color (and shades close to it), black and white | 5.3 |
| Group shapes, text boxes and images | 2.4 |
| Text boxes with font, size, boldness, orientation, rotation | 6.1 |
| Speech balloons, thought clouds, speech/caption boxes | 6.2 |
| Contained within the panel behind or floating on top | 6.3 |
| Export project or page as native format (reopenable), JPG, PNG, PDF | 7.2, 7.3, 7.4 |
| Store exports in a selectable folder | 7.2 (File System Access API) |
| Show how heavy the comic is and the exported weight | 7.5 |
| Gradient colors for any background, like PowerPoint; transparency gradients on images in shape backgrounds | 8.7, 8.8 |
| Easy, intuitive, good-looking, with extras | 0.2, 8.1–8.8, 6.4, 6.5, 3.5 |

---

## 8. Risks and open decisions

| Topic | Risk | Mitigation |
|---|---|---|
| Layout geometry | Edge cases with diagonals, T-junction chains and degenerate faces | Pure core module, property-based tests and fuzzing (3.1, 10.2). Keep the last valid layout during drags. |
| Browser support for folders | File System Access only works in Chromium browsers | ZIP download fallback (7.2). Document it in the README. |
| Storage limits | Big art can exceed browser quota | Request persistent storage, downscale on import, weight dashboard with one-click fixes, `.cbpm` export and folder linking (1.1, 4.1, 7.4, 7.5). |
| Canvas size limits | Very high-DPI exports exceed maximum canvas size | Tiled rendering (7.1). |
| Font licensing | Some popular comic fonts are not free to embed | Bundle open-license fonts only. Users can upload their own (6.1). |
| AI agent safety | An agent making unwanted mass edits | Pairing code, localhost only, a pause button, automatic snapshot per session, source-tagged history, one-click undo of all agent changes (9.3, 9.5). |
| Scope | The project is large | Use the MVP milestone after Phase 4 to get feedback early. Phases 5–9 are mostly independent of each other and can be reordered. |

**Decisions you may want to revisit before starting:**
1. **Svelte or plain TypeScript?** The roadmap uses Svelte for the UI. If you prefer no framework at all, the core, canvas and services stay the same and only `src/ui` changes.
2. **Desktop wrapper.** If browser storage or folder access becomes limiting, the same app can be wrapped with Tauri later to get native file system access. No other code changes are needed.
3. **Units.** Geometry is stored in millimetres. Webtoon-only users might prefer pixels, but conversion happens at the edges, so either works.
