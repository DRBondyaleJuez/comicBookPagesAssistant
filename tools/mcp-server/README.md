# MCP server

Lets AI agents such as Claude Code plan, lay out and letter comics. It offers the app's [automation API](../../docs/agent/README.md) as MCP tools, in two modes:

- **Live**: connected to the app open in your browser. You see every change as it happens, can undo it, and can pause the agent.
- **File**: works on a `.cbpm` file without the app. Page previews and exports need the live mode.

## Set up

Build it once (Node 20.19 or newer), and again after updating the project:

```bash
npm install
npm run build:tools
```

Then add it to your agent. For Claude Code, from this project's folder:

```bash
claude mcp add comic-panels -- node tools/mcp-server/dist/index.js
```

To use it from other folders, give the full path and add `--scope user`:

```bash
claude mcp add --scope user comic-panels -- node "C:/path/to/ComicBookPanelManager/tools/mcp-server/dist/index.js"
```

Other MCP clients take the same command in their configuration file:

```json
{
  "mcpServers": {
    "comic-panels": {
      "command": "node",
      "args": ["C:/path/to/ComicBookPanelManager/tools/mcp-server/dist/index.js"]
    }
  }
}
```

## Work live

1. Open the app and press **Connect AI agent** (the robot in the top bar). It shows a code such as `K7QM-3XPD`.
2. Tell the agent: “Connect to my comic with the code K7QM-3XPD”.
3. The status bar says **Agent connected**. Changes are outlined on the canvas, and the app follows the agent from page to page (you can turn that off).

**Pause agent**, beside it in the status bar, refuses everything the agent asks for until you resume it. **Disconnect** ends the connection. After a reload the app reconnects by itself.

Every change is one undo step marked as the agent's in the History tab. The agent can undo its own steps but stops at yours. A version named “Before agent changes” is saved before its first change.

## Work on a file

Ask the agent to open a file by its path, or open one from the start:

```bash
node tools/mcp-server/dist/index.js --file my-comic.cbpm
```

Every change is saved to the file right away. Before the first one, a copy is kept beside it as `my-comic.before-agent-<date>.cbpm`. If another program changes the file meanwhile, the agent is told to open it again instead of overwriting it.

Don't edit a file this way while the app is linked to it (File → Link to a folder): the app would write its own version over it. Use the live mode instead.

## Tools

| For                 | Tools                                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connecting          | `connect_app`, `connection_status`, `list_projects`, `open_project`, `create_project`                                                                                         |
| Reading             | `get_project_outline`, `get_page`, `describe_layout`, `get_page_spec`, `find_elements`, `get_selection`, `get_settings`                                                       |
| Pages               | `create_chapter`, `create_pages`, `delete_pages`, `set_page_notes`, `set_page_tags`, `update_settings`                                                                        |
| Whole pages         | `apply_page_spec` (layout, lettering and panel descriptions from one description)                                                                                             |
| Layout              | `list_layout_templates`, `apply_layout_template`, `split_panel`, `add_divider`, `move_node`, `move_divider`, `merge_panels`, `remove_dividers`, `set_gutter`, `update_panels` |
| Images              | `import_image`, `set_panel_image`, `adjust_image`, `list_images`, `get_image_details`, `list_image_adjustments`, `add_image_adjustment`, `remove_image_adjustments`           |
| Lettering and more  | `add_balloon`, `add_text`, `add_sfx`, `add_shape`, `place_floating_image`, `set_fill`, `update_element`, `delete_elements`, `group_elements`, `ungroup_elements`              |
| Everything together | `run_batch` (several changes as one undo step), `undo`, `redo`, `describe_command`, `run_command`                                                                             |
| Results             | `render_page_preview` (returns a picture), `export` (writes files into a folder)                                                                                              |

Images can be given as file paths, web addresses, `data:` URLs or ids from `list_images`.

Resources: `comic://guide` (concepts and recipes), `comic://reference` (every method), `comic://schema/document` (the document's JSON Schema) and `comic://templates` (the layout catalog).

## Options

| Option           | Meaning                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `--file <path>`  | Open a `.cbpm` file right away                                                                                            |
| `--port <n>`     | Listen on this port only. The app looks on ports 17870 to 17874; by default the server takes the first free one           |
| `--origin <url>` | Also accept the app when it is served from this site, such as `https://comics.example.com` (separate several with commas) |

## How the connection is protected

- The server listens on `127.0.0.1` only, so other computers can't reach it.
- Any website can try to open a connection to your computer, so only pages served from this computer (or a site allowed with `--origin`) are accepted.
- An app has no access to the agent, nor the agent to the app, until each has proven that it knows the one-time code. The code itself is never sent. It stops working when used, when the dialog closes, or after five wrong tries.
- Reconnecting after a reload uses a key kept in the tab (`sessionStorage`), replaced on every connection.

A connected agent can read and change every comic in the app, read images from paths it is given, and write exports into folders it names. Your agent's own permission settings decide which of these it asks you about.

## Problems

- **“No app is waiting to connect”**: the dialog with the code has to stay open until the agent connects.
- **The app never connects**: check that the agent has the server running (`/mcp` in Claude Code). If the app is on a website rather than `localhost`, start the server with `--origin`; the browser may also ask for permission to reach this computer. Safari doesn't allow this from `https` pages.
- **“Different version”**: run `npm run build:tools` and restart the agent.
