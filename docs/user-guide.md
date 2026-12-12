# User guide

Comic Book Panel Manager runs in your browser. Your comics stay on your computer, in the browser's own storage: there is no account and nothing is uploaded.

- [Getting started](#getting-started)
- [Page format](#page-format)
- [Pages and chapters](#pages-and-chapters)
- [Panels](#panels)
- [Images](#images)
- [Image editor](#image-editor)
- [Colors, gradients and effects](#colors-gradients-and-effects)
- [Lettering](#lettering)
- [Selecting, layers and groups](#selecting-layers-and-groups)
- [Undo, history and versions](#undo-history-and-versions)
- [Comic weight](#comic-weight)
- [Export](#export)
- [Files and backups](#files-and-backups)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [If something goes wrong](#if-something-goes-wrong)

## Getting started

![The home screen with one comic](images/home.png)

New here? Press **Sample comic** on the home screen. You get your own copy of a six-page comic to take apart. **Help → Take the tour** shows you around in a minute.

To start your own, press **New comic**:

1. **Story**: the title, and whether it reads left to right or right to left (manga).
2. **Page format**: pick a size or type your own. See [Page format](#page-format).
3. **Start with**: a blank page, a number of chapters and pages, or a layout template that every page begins with.

![Choosing a layout template in the new comic wizard](images/start-with.png)

The editor has four parts:

- **Left**: the pages, grouped by chapter.
- **Middle**: the page. The bar at the bottom shows what the keys do with the tool you are using.
- **Right**: the inspector. **Design** shows whatever is selected, **Page** has the title, status, notes and tags, and **Layers** and **History** are what they say.
- **Top**: the tools, and everything else.

Can't find something? Press **Ctrl+K** (⌘K on a Mac) and type what you want. The command palette reaches every action, page, template and image.

Your work is saved as you go. The status bar says **Saved** when it is.

The language, the theme (dark, light or high contrast) and other preferences are under **File → App settings…**.

## Page format

![The page format step with sizes on the left and a preview on the right](images/page-format.png)

| Word           | Meaning                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- |
| **Trim**       | The page after it is cut: its real size.                                                            |
| **Bleed**      | A strip outside the trim that gets cut off. Art that should reach the edge has to continue into it. |
| **Padding**    | The empty margin inside the trim. It is the same on every page.                                     |
| **Live area**  | What is left inside the padding. Panels go here.                                                    |
| **Gutter**     | The space between panels.                                                                           |
| **Resolution** | Dots per inch. Print usually needs 300 or more.                                                     |

You can work in millimetres, inches or pixels.

To change the format later, open **Project settings** (the gear in the top bar). If the comic has pages already, choose how they adapt:

- **Scale proportionally**: everything grows or shrinks with the page.
- **Keep positions**: nothing moves; only the page around it changes.
- **Re-fit layout**: panels fill the new live area, and free elements are scaled.

A preview shows the result before you apply it, and it is one undo step.

## Pages and chapters

In the list on the left:

- Click a page to open it. Shift- or Ctrl-click selects several.
- Drag pages to reorder them or move them to another chapter. Drag a chapter's title to move the whole chapter.
- Right-click a page or a chapter for everything else, such as duplicating, moving or deleting it, or exporting a chapter.

Give each page a **status** (idea, draft, inked, lettered, done), notes, and tags for characters, locations and events in the inspector's **Page** tab.

**Storyboard**, in the top bar, shows every page at once, with a synopsis per chapter, filters by status and tag, and your progress.

![The storyboard with the pages of two chapters](images/storyboard.png)

The eye in the top bar has more ways to look at pages: facing pages side by side, the previous page as a faint onion skin, an overview of the chapter, rulers, guides, a grid, and a reader that shows the comic the way a reader sees it (**F5**).

## Panels

A page starts as one panel that fills the live area. You don't draw panels one by one: you cut that one into pieces. The space between them stays even, and neighbours always adapt to each other.

![Splitting a page into rows and columns, then dragging the space between them](images/splitting.png)

### Splits, for straight grids

Choose **Split panels** (**S**) and click a panel where you want the cut. **Tab** switches between a horizontal and a vertical cut. Drag across the panel to cut at an angle.

For even parts, select a panel and use **Split into** in the inspector: rows or columns, how many, and ratios such as `1:2:1` if they should differ.

### Lines, for everything else

Choose **Divider lines** (**L**), click on the border of the live area or on a divider to start, and click wherever the line should turn. It finishes by itself when it reaches the border or another divider, and the panels on both sides appear. **Backspace** takes back the last corner and **Esc** cancels.

Both tools make the same dividers, so you can mix them on one page.

### Changing a layout

With the **Select** tool (**V**):

- **Drag a divider** to move it. Every panel that touches it follows. Shift keeps its angle.
- **Delete a divider** to join the panels on its two sides, or select neighbouring panels and press **Merge panels**.
- **Drag a node** to move a corner. Nodes are where dividers meet or end; press **N** to see them all. Nodes on the border or on another divider slide along it. Right-click one to lock it, detach it or delete it.

![A slanted layout with its nodes showing](images/nodes.png)

Select a panel to change its border, corners, inked look and background. **Extend to page edge** lets its outer sides run on to the trim or into the bleed. Select a divider to give it a gutter of its own; the page's gutter is in the inspector when nothing is selected.

**Description** says what a panel should show. It appears in empty panels while you work and never in exports.

### Templates

**Layout templates**, in the toolbar, has 20 ready-made layouts. Click one to use it on the current page, or on all the pages selected in the list. Images already in panels move to the new ones in reading order.

![The layout template gallery open beside the page](images/templates.png)

**Save current layout as template** keeps one of your own, in this comic or for all your comics. Star the ones you use most.

## Images

Drop pictures onto the page, paste them, or import them into the **Asset library** in the toolbar. PNG, JPG, WebP, GIF and SVG work.

| Drop an image…          | and it becomes                   |
| ----------------------- | -------------------------------- |
| on a panel or frame     | that panel's art, filling it     |
| in a gutter or margin   | a floating image                 |
| anywhere, holding Shift | a floating image over the panels |
| anywhere, holding Ctrl  | the page background              |

### Crop mode

Double-click the art in a panel, or select the panel and press **Enter**. The parts outside the panel show faintly.

![Cropping the art in a panel, with the hidden part showing faintly](images/crop.png)

Drag to move it, use the corners or the wheel to scale it, and the round handle to turn it. **Fill** covers the panel, **Fit** shows the whole image. **Esc** finishes. However much you adjust, it is one undo step, and the framing holds when the panel changes shape.

Hold **Alt** and drag one panel's art onto another to swap them.

The inspector shows the **DPI** the image will print at. When it is too low for print, make it smaller or use a larger picture.

### Floating images

These lie over or under the panels, which is useful for a character that breaks out of a panel. Place the image over the panel and use **Break out of panel** in the inspector: only the part above or below the line you set spills over the edge.

## Image editor

Select an image and press **I**. Nothing here changes the original picture: adjustments are a list you can reorder, switch off or delete at any time.

**Add adjustment** has brightness, contrast, levels, saturation, temperature, black and white, threshold, blur, sharpening, halftone and more. The **Presets** tab has ready-made looks, and you can save your own. The first button above the picture compares before and after.

**Copy adjustments** takes the whole list to another image. To give it to several at once, select them on the page, right-click and paste.

### Color to transparent

Removes a background color, such as white paper or a green screen.

![A green background removed from a portrait](images/color-to-transparent.png)

1. Add **Color to transparent** and click the color in the picture. You can add up to four colors.
2. Raise **Tolerance** until the background is gone, and **Softness** if the edges look jagged.
3. If it also removes something you want to keep, such as the white of an eye, set **Where** to connected areas only and click the areas to clear.

The eye above the picture shows the mask: white is kept and black is transparent.

### Selective color

Keeps one color and takes the rest away.

![Everything but the red mug turned gray, with a before and after divider](images/selective-color.png)

- **Color splash**: the chosen color stays and everything else turns gray.
- **Mono tint**: the picture becomes shades of the chosen color.
- **Isolate**: only the chosen color stays; the rest becomes white, black or transparent. This is handy for pulling line art off a scan.

Start from a preset such as **Noir red** or **Ink only (black)**, then pick the **Target color** from your picture.

**Bake to new asset** saves the result as a new picture, which makes heavy pages draw faster. The original stays in the library.

## Colors, gradients and effects

Panels, shapes, balloons, sound effects and the page background share one **Fill** control: none, a solid color, a gradient, an image, and for panels and shapes a screentone. Gradients have up to eight colors, and you can save them in the comic. With a radial gradient open, drag its center on the page. Images can fade out towards an edge.

**Comic effects** (**Shift+F**) adds focus lines, speed lines, paper textures, screentones and shadows.

The **Shapes** tool draws rectangles, ellipses, stars, polygons and free paths. Turn on **Acts as panel** to use a shape as a frame for an image, for insets and round flashbacks.

## Lettering

![A selected speech balloon with its settings in the inspector](images/lettering.png)

### Balloons

Choose **Balloons** (**B**), click on the page and type. The balloon grows around the words. Drag instead of clicking for a fixed size. **Enter** or a double-click edits it again.

There are eight kinds: speech, rounded speech, thought, shout, whisper, electronic, caption and narration. Drag the **dot** at the end of the tail to the speaker's mouth, and the **ring** to bend it. The inspector can add more tails, or link a balloon to the one it continues into.

### Text and sound effects

**Text** (**T**) is for plain lettering, and **SFX lettering** (**X**) for big drawn words, with outlines, depth, warps and jitter. To set sound effects along a curve, draw a path with the pen (**P**) and select both.

Text can follow a **Text style**: change the style and everything that uses it changes. The font list has 44 fonts under four headings: dialogue and handwriting, action and titles, horror, and eras and machines. Search it by name or by mood, such as “horror”, “blood” or “handwriting”. Add your own fonts (TTF, OTF, WOFF, WOFF2) from the font list; they are saved with the comic.

### Placement

How a balloon or text relates to the panel under it. The three buttons are in the inspector:

| Placement              | What it does                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| **Float above panels** | It can cross gutters, and layout changes leave it alone.                                         |
| **Keep inside panel**  | It can't leave the panel, and it moves and shrinks with the panel. The tail may still point out. |
| **Clip by panel edge** | It belongs to the panel, and the panel's border cuts it off.                                     |

Set what new balloons do in **Project settings**.

### From a script

**Lettering tools → Import script…** turns a script into pages, panels and balloons:

```text
PAGE 1
PANEL 1: A rooftop at night.
CAPTION: Meanwhile, downtown…
MAYA (WHISPER): Did you hear that?
PANEL 2
SFX: KRAK
LEO (SHOUT): Look out!
```

The same menu has **Find and replace…** for the whole comic.

Pages and balloons with too many words get a warning. The limits are in **Project settings**. The reading order is worked out for you; the **Lettering** section in the inspector's **Page** tab lets you change it.

## Selecting, layers and groups

- Click to select, Shift-click to add, or drag a box around elements.
- The **Layers** tab lists everything on the page. Drag rows to restack them, and hide, lock or rename them there.
- **Ctrl+G** groups the selection, so it moves, scales and turns as one thing. Groups can hold groups. **Ctrl+Shift+G** takes one apart.
- Double-click a group to work inside it; everything else dims. **Esc** leaves it.
- **Arrange** in the inspector aligns and spaces elements, relative to the selection, the page or the live area.
- Things snap to each other, the page and your guides as you drag. Hold **Ctrl** to stop that. Drag from a ruler to add a guide.

Everything can be done without a mouse. **Tab** goes through the panels, elements and dividers, and the arrows move them. With a drawing tool, the arrows move a pointer, **Enter** clicks and **Space** starts and ends a drag.

## Undo, history and versions

**Ctrl+Z** undoes. The **History** tab lists every step and who made it (you, a script, an AI agent or the assistant). Click one to go back to it.

Undo is forgotten when you close the comic. **Versions** are not: save one before a big change with **Ctrl+Alt+S**. The app also saves some by itself, such as after half an hour of work and before replacing a layout. Restoring a version can be undone too.

## Comic weight

The size in the status bar opens **Comic weight**, which shows what makes your comic big.

![The weight dashboard with sizes by chapter, page and image](images/weight.png)

You get the size of each chapter, page and image, an estimate of how large each export will be, and how much browser storage is left. **Make it lighter** offers fixes such as removing unused images, shrinking ones that are larger than print needs, and baking heavy adjustments, with what each would save.

## Export

Press **Export** or **Ctrl+E**.

![The export dialog](images/export.png)

| Format            | Use it for                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| **PNG**           | Best quality. Can have a transparent background.                                                              |
| **JPG**, **WebP** | Smaller files for the web.                                                                                    |
| **PDF**           | Printing. Pages at their real size, with bleed, crop marks and facing pages if you want them.                 |
| **CBZ**           | Comic reader apps.                                                                                            |
| **.cbpm**         | The comic itself, with every layer, to open here again or share. See [Files and backups](#files-and-backups). |

1. Choose the pages: the current one, the selected ones, some chapters or the whole comic.
2. Choose the format and resolution: 300 DPI for print, 150 for the web. For a printer, include the bleed.
3. Choose where it goes. Chrome and Edge can write into a folder you pick, and remember it. Other browsers download a file, or a ZIP when there are several.

**File names** are built from parts such as `{project}` and `{pageNo}`, with examples as you type. Start from a **preset** (Web preview, Print 300 DPI, Print PDF, Comic reader) or save your own settings as one.

## Files and backups

Your comics live in this browser, on this computer. Clearing the browser's site data deletes them, so keep copies of what matters:

- **File → Save a copy as .cbpm…** saves the whole comic in one file, with its images and fonts. On the home screen it is in the menu of each comic.
- **File → Link to a folder…** (Chrome and Edge) also writes that file into a folder of yours every time the comic is saved. If the folder is synced or backed up, so is your comic.
- **Open file…** on the home screen opens a `.cbpm` file. You can also drop it there.
- **File → Import pages from a file…** brings chapters from another comic into this one.

Browsers may clear stored data when the disk is nearly full. **Project settings → Request persistent storage** asks yours not to.

## Keyboard shortcuts

Press **?** in the editor for this list. You can change the shortcuts there. On a Mac, Ctrl is ⌘ and Alt is ⌥.

### General

| Action             | Keys                     |
| ------------------ | ------------------------ |
| Command palette    | `Ctrl+K`                 |
| Keyboard shortcuts | `?`                      |
| Undo               | `Ctrl+Z`                 |
| Redo               | `Ctrl+Shift+Z`, `Ctrl+Y` |
| Find and replace   | `Ctrl+F`                 |
| Export             | `Ctrl+E`                 |
| Save version       | `Ctrl+Alt+S`             |
| Automation console | `` Ctrl+` ``             |

### Tools

| Action                         | Keys      |
| ------------------------------ | --------- |
| Select                         | `V`       |
| Hand (pan)                     | `H`       |
| Split panels                   | `S`       |
| Divider lines                  | `L`       |
| Text                           | `T`       |
| Balloons                       | `B`       |
| SFX lettering                  | `X`       |
| Keyboard pointer on the canvas | `C`       |
| Edit the selected image        | `I`       |
| Comic effects                  | `Shift+F` |

### Shapes

| Action       | Keys |
| ------------ | ---- |
| Rectangle    | `R`  |
| Ellipse      | `E`  |
| Star / burst | `K`  |
| Polygon      | `Y`  |
| Pen          | `P`  |

### Edit

| Action     | Keys     |
| ---------- | -------- |
| Select all | `Ctrl+A` |
| Copy       | `Ctrl+C` |
| Cut        | `Ctrl+X` |
| Paste      | `Ctrl+V` |
| Duplicate  | `Ctrl+D` |

### Arrange

| Action         | Keys           |
| -------------- | -------------- |
| Group          | `Ctrl+G`       |
| Ungroup        | `Ctrl+Shift+G` |
| Lock or unlock | `Ctrl+Shift+L` |
| Hide           | `Ctrl+Shift+H` |
| Bring forward  | `Ctrl+]`       |
| Send backward  | `Ctrl+[`       |
| Bring to front | `Ctrl+Shift+]` |
| Send to back   | `Ctrl+Shift+[` |

### View

| Action                     | Keys                |
| -------------------------- | ------------------- |
| Zoom in                    | `Ctrl+=`, `Ctrl++`  |
| Zoom out                   | `Ctrl+-`            |
| Fit page                   | `Shift+1`, `Ctrl+0` |
| Fit width                  | `Shift+2`           |
| 100% (actual size)         | `Shift+0`           |
| Show layout nodes          | `N`                 |
| Spread view (facing pages) | `Shift+S`           |
| Onion skin (previous page) | `Shift+O`           |
| Chapter overview           | `Shift+C`           |
| Reader mode                | `F5`                |

### Canvas

| Action                                                           | Keys               |
| ---------------------------------------------------------------- | ------------------ |
| Nudge the selection or move a divider (Shift: 10 steps)          | `←`, `→`, `↑`, `↓` |
| Select the next panel, element or divider (Shift: previous)      | `Tab`              |
| With a drawing tool: move the keyboard pointer (Shift: 10 steps) | `←`, `→`, `↑`, `↓` |
| Click with the keyboard pointer                                  | `Enter`            |
| Start or end a drag with the keyboard pointer                    | `Space`            |
| Delete the selection                                             | `Del`, `Backspace` |
| Deselect, leave a group or finish editing                        | `Esc`              |
| Edit the selected text, or reframe the selected image            | `Enter`            |
| Pan from any tool (hold)                                         | `Space`            |
| Switch the split direction (split tool)                          | `Tab`              |
| Keep the angle, or a square shape (hold while dragging)          | `Shift`            |
| Draw from the center; drag a panel image to swap it (hold)       | `Alt`              |
| Turn snapping off while dragging (hold)                          | `Ctrl`             |

## If something goes wrong

- **“Could not save” in the status bar**: click it to try again. If the browser has no room left, **Comic weight** opens with a button that saves the comic as a file straight away and ways to make room. Don't close the page before one of the two has worked.
- **The browser or computer crashed**: open the comic again. The app offers the work that was not saved yet, and keeps the other copy as a version.
- **Part of the editor shows an error**: the rest keeps working. **Try again** usually brings it back, and you can save a copy of the comic from there.
- **An image looks blurry in print**: check its DPI in the inspector. Under 150 it will look soft; 300 is what print usually needs.
- **The folder is not being written to**: the browser forgot the permission. Click the folder's name in the status bar to allow it again.

For scripts and AI agents, see the [automation guide](agent/README.md) and the [MCP server](../tools/mcp-server/README.md).
