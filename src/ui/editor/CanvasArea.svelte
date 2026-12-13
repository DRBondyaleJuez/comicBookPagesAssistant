<script lang="ts">
  import { localizeDecimals, tr, tx } from '@ui/i18n';
  import AgentHighlight from '../agent/AgentHighlight.svelte';
  import { untrack } from 'svelte';
  import {
    Renderer,
    type CanvasColors,
    type ElementTransform,
    type GuideAxis,
    type GuideChange,
  } from '@canvas/renderer';
  import {
    ToolController,
    pageNodes,
    selectedBalloon,
    selectedFocus,
    focusCenter,
    radialHandleOf,
    radialHandlePoints,
    snapMovingBox,
    snapTargets,
    type CanvasToolId,
    type SnapContext,
    type ToolContext,
    type ToolPointer,
  } from '@canvas/tools';
  import { screenToWorld, worldToScreen } from '@canvas/viewport';
  import { tailHandles } from '@core/balloons';
  import { toFrameSpace } from '@canvas/cropHandles';
  import FlipHorizontal2 from '@lucide/svelte/icons/flip-horizontal-2';
  import FlipVertical2 from '@lucide/svelte/icons/flip-vertical-2';
  import { imageTargetFill } from '@core/assets';
  import {
    FLOATING_IMAGE_SHARE,
    centerImage,
    containImage,
    coverImage,
    panImage,
    floatingImageSize,
    polygonContains,
    rectPolygon,
    resetImage,
    scaleImageAround,
  } from '@core/geometry';
  import Lock from '@lucide/svelte/icons/lock';
  import LockOpen from '@lucide/svelte/icons/lock-open';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Unlink from '@lucide/svelte/icons/unlink';
  import { nodeAt, nodesOfEdges, panelAt } from '@canvas/layoutHit';
  import { computeLayout, computePanels, facingPage } from '@core/layout';
  import { getPageImageContext } from '../stores/pageImages.svelte';
  import { readingBadges } from '@core/lettering';
  import {
    addElements,
    addGuide,
    deleteLayoutNode,
    setImageFill,
    setPanelImage,
    detachLayoutNode,
    moveGuide,
    removeGuide,
    setNodeLock,
    removeElements,
    transformElements,
    updateText,
  } from '@core/commands';
  import {
    bleedRect,
    createImageElement,
    createImageFill,
    findElement,
    formatLength,
    liveArea,
    orderedPageIds,
    type AssetId,
    type BalloonElement,
    type ElementId,
    type ImageFill,
    type ImageTarget,
    type NodeId,
    type PageId,
    type Point,
    type TextElement,
  } from '@core/model';
  import { Button, ContextMenu, IconButton, Kbd, type MenuItem } from '../components';
  import { getAssetManager } from '../stores/assets.svelte';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext, type DropTarget } from '../stores/editor.svelte';
  import { theme } from '../theme/theme.svelte';
  import { getElementActionsContext, keepsRatio } from './elementActions';
  import { elementMenuItems } from './elementMenu';
  import Ruler from './Ruler.svelte';
  import { announce } from '../a11y/announce.svelte';
  import { elementLabel } from '../lib/layers';
  import { canvasObjects, nextObject, type CanvasObject } from './canvasFocus';
  import { KeyboardPointer, arrowStep } from './keyboardPointer.svelte';
  import TextEditor from '../text/TextEditor.svelte';
  import PerfOverlay from '../perf/PerfOverlay.svelte';

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const actions = getElementActionsContext();
  const assets = getAssetManager();

  let stageEl: HTMLDivElement | undefined = $state();
  let renderer = $state.raw<Renderer | null>(null);
  // An error while drawing is thrown again here, where the error boundary around the canvas sees it.
  let drawError = $state.raw<{ error: unknown } | null>(null);
  $effect(() => {
    if (drawError) throw drawError.error;
  });
  /** ?perf in the address shows frame times and cache sizes. */
  const showPerf = new URLSearchParams(location.search).has('perf');
  let size = $state({ width: 0, height: 0 });
  let spaceHeld = $state(false);
  let panning = $state(false);
  let hoverCursor = $state<string | null>(null);
  let screenCursor = $state<Point | null>(null);
  let menu = $state({ open: false, x: 0, y: 0 });

  const settings = $derived(doc.project.settings);
  const handMode = $derived(editor.tool === 'hand' || spaceHeld);

  function readColors(el: HTMLElement): CanvasColors {
    const css = getComputedStyle(el);
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    return {
      bleedTint: v('--color-guide-bleed', 'rgba(255,92,108,0.5)'),
      trim: v('--color-guide-bleed', 'rgba(255,92,108,0.8)'),
      live: v('--color-guide-live', 'rgba(122,184,255,0.8)'),
      safe: v('--color-guide-safe', 'rgba(95,211,154,0.75)'),
      grid: v('--color-guide-grid', 'rgba(168,162,180,0.22)'),
      center: v('--color-guide-center', 'rgba(242,193,78,0.7)'),
      guide: v('--color-guide', '#19d3ff'),
      projectGuide: v('--color-guide-project', '#d066ff'),
      shadow: 'rgba(0,0,0,0.5)',
      note: v('--color-ink', '#17161c'),
      selection: v('--color-selection', '#ff6a45'),
      smartGuide: v('--color-smart-guide', '#ff3d8b'),
    };
  }

  function onGuideChange(change: GuideChange) {
    const pageId = editor.currentPageId ?? undefined;
    const target = { scope: change.scope, pageId, axis: change.axis, index: change.index };
    if (change.position === null) doc.run(removeGuide, target);
    else doc.run(moveGuide, { ...target, position: change.position });
  }

  const round = (v: number) => Math.round(v * 1000) / 1000;

  function onTransformEnd(changes: ElementTransform[]) {
    const pageId = editor.currentPageId;
    const page = pageId ? doc.project.pages[pageId] : undefined;
    if (!pageId || !page) return;
    const rounded = changes.map((c) => ({
      id: c.id,
      x: round(c.x),
      y: round(c.y),
      width: round(c.width),
      height: round(c.height),
      rotation: round(c.rotation),
    }));
    // A press on a handle without moving changes nothing: no undo step.
    const same = (a: number, b: number) => Math.abs(a - b) < 1e-3;
    const moved = rounded.some((c) => {
      const e = findElement(page.elements, c.id)?.element;
      return (
        !e ||
        !same(e.x, c.x) ||
        !same(e.y, c.y) ||
        !same(e.width, c.width) ||
        !same(e.height, c.height) ||
        !same(e.rotation, c.rotation)
      );
    });
    if (moved) doc.run(transformElements, { pageId, changes: rounded });
  }

  function snapContext(exclude: readonly ElementId[]): SnapContext | null {
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    if (!page) return null;
    return {
      project: doc.project,
      page,
      settings: editor.snap,
      exclude: new Set(exclude),
      gridSpacing: editor.overlays.grid ? editor.overlays.gridSpacing : null,
      guidesVisible: editor.overlays.guides,
    };
  }

  /** Snaps a point dragged by a resize handle; Ctrl turns snapping off. */
  let modHeld = false;
  function snapPoint(point: Point, ids: ElementId[]) {
    const ctx = snapContext(ids);
    if (!ctx || modHeld) return null;
    const box = { x: point.x, y: point.y, width: 0, height: 0 };
    const snap = snapMovingBox(box, snapTargets(ctx), ctx, editor.zoom);
    return { point: { x: point.x + snap.dx, y: point.y + snap.dy }, guides: snap.guides };
  }

  // Tools see the editor through this object; getters keep it live.
  const toolContext: ToolContext = {
    get renderer() {
      return renderer!;
    },
    get project() {
      return doc.project;
    },
    get pageId() {
      return editor.currentPageId;
    },
    get zoom() {
      return editor.zoom;
    },
    get selection() {
      return editor.selectedElementIds;
    },
    get container() {
      return editor.isolatedGroupId;
    },
    get snap() {
      return editor.snap;
    },
    get gridSpacing() {
      return editor.overlays.grid ? editor.overlays.gridSpacing : null;
    },
    get guidesVisible() {
      return editor.overlays.guides;
    },
    get live() {
      return liveArea(doc.project.settings);
    },
    get layoutSelection() {
      return { panels: editor.selectedPanelIds, edges: editor.selectedEdgeIds };
    },
    get splitVertical() {
      return editor.splitVertical;
    },
    get visibleNodes() {
      return visibleNodes;
    },
    get shapeKind() {
      return editor.shapeKind;
    },
    get balloonKind() {
      return editor.balloonKind;
    },
    get gradientHandle() {
      return radialHandle;
    },
    get editingShapeId() {
      return editor.editingShapeId;
    },
    setEditingShape: (id) => {
      editor.editingShapeId = id;
    },
    get crop() {
      return editor.crop;
    },
    setCropFill: (fill) => {
      if (editor.crop) editor.crop = { ...editor.crop, fill };
    },
    finishCrop: () => {
      actions.finishCrop();
    },
    setSelection: (ids) => editor.selectElements(ids),
    editText: (element, isNew, options) => startTextEdit(element, isNew, options?.created),
    setLayoutSelection: (selection) => editor.selectLayout(selection),
    setLayoutHover: (hover) => {
      if (hover.panel !== undefined && hover.panel !== editor.hoveredPanelId)
        editor.hoveredPanelId = hover.panel;
      if (hover.edge !== undefined && hover.edge !== editor.hoveredEdgeId) editor.hoveredEdgeId = hover.edge;
      if (hover.node !== undefined && hover.node !== editor.hoveredNodeId) editor.hoveredNodeId = hover.node;
    },
    setInvalidNode: (id) => {
      if (id !== editor.invalidNodeId) editor.invalidNodeId = id;
    },
    setHint: (text) => {
      if (text !== editor.canvasHint) editor.canvasHint = text;
    },
    panBy: (dx, dy) => editor.panBy(dx, dy),
    run: (def, payload) => doc.run(def, payload),
  };
  const tools = new ToolController(() => toolContext);

  // Create the renderer once the stage element exists.
  $effect(() => {
    const el = stageEl;
    if (!el) return;
    const r = new Renderer(el, doc.store, {
      onError: (error) => (drawError ??= { error }),
      onGuideChange,
      onTransformEnd,
      snapPoint,
      formatLength: (mm) => localizeDecimals(formatLength(mm, settings.unit, settings.dpi)),
    });
    r.setImageSource((hash) => assets.imageUrl(hash));
    renderer = r;
    // Tests inspect the canvas through this hook.
    if (import.meta.env.DEV) (window as unknown as { cbpmRenderer?: Renderer }).cbpmRenderer = r;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      size = { width: entry.contentRect.width, height: entry.contentRect.height };
      r.setSize(size.width, size.height);
      editor.viewportSize = { width: size.width, height: size.height };
      editor.applyFit();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      r.destroy();
      renderer = null;
    };
  });

  $effect(() => {
    const pageId = editor.currentPageId;
    untrack(() => tools.cancel());
    renderer?.setPage(pageId);
  });

  $effect(() => {
    renderer?.setView(editor.viewTransform);
  });

  $effect(() => {
    renderer?.setOverlays($state.snapshot(editor.overlays));
  });

  $effect(() => {
    void theme.current;
    if (renderer && stageEl) renderer.setColors(readColors(stageEl));
  });

  $effect(() => {
    renderer?.setInteractive(!handMode);
  });

  $effect(() => {
    // While editing points the anchors replace the transformer.
    renderer?.setSelection(editor.editingShapeId || editor.crop ? [] : editor.selectedElementIds);
  });

  $effect(() => {
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    const selected = page
      ? editor.selectedElementIds.flatMap((id) => findElement(page.elements, id)?.element ?? [])
      : [];
    renderer?.setKeepRatio(keepsRatio(selected, editor.lockRatio));
  });

  $effect(() => {
    renderer?.setHover(editor.hoveredElementId);
  });

  $effect(() => {
    renderer?.setIsolation(editor.isolatedGroupId);
  });

  const currentPage = $derived(editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined);

  // Reading-order numbers follow the page while that overlay is on.
  $effect(() => {
    const page = currentPage;
    const on = editor.overlays.readingOrder;
    renderer?.setReadingBadges(on && page ? readingBadges(page, doc.project.settings) : null);
  });
  /** Node handles shown: all of them with N or the line tool, else the selected dividers' nodes. */
  const visibleNodes = $derived.by((): 'all' | NodeId[] => {
    if (editor.showNodes || editor.tool === 'line') return 'all';
    return currentPage ? nodesOfEdges(currentPage.layout, editor.selectedEdgeIds) : [];
  });

  $effect(() => {
    renderer?.setCrop(editor.crop);
  });

  $effect(() => {
    const target = editor.dropTarget;
    renderer?.setDropTarget(target?.kind === 'float' ? null : target);
  });

  // Crop mode ends if its image goes away (undo, delete, another page).
  $effect(() => {
    const crop = editor.crop;
    if (!crop) return;
    const fill = imageTargetFill(doc.project, crop.pageId, crop.target);
    if (fill?.type !== 'image' || crop.pageId !== editor.currentPageId) untrack(() => actions.cancelCrop());
  });

  $effect(() => {
    const cropping = !!editor.crop;
    renderer?.setLayoutHighlight({
      hoverPanel: cropping ? null : editor.hoveredPanelId,
      hoverEdge: cropping ? null : editor.hoveredEdgeId,
      panels: cropping ? [] : editor.selectedPanelIds,
      edges: cropping ? [] : editor.selectedEdgeIds,
      nodes: visibleNodes,
      hoverNode: editor.hoveredNodeId,
      invalidNode: editor.invalidNodeId,
    });
  });

  /** The tool that handles plain pointer input on the canvas. */
  const pointerTool = $derived<CanvasToolId>(
    editor.crop
      ? 'crop'
      : editor.editingShapeId && editor.tool === 'select'
        ? 'points'
        : editor.tool === 'split' ||
            editor.tool === 'line' ||
            editor.tool === 'shape' ||
            editor.tool === 'text' ||
            editor.tool === 'balloon' ||
            editor.tool === 'sfx'
          ? editor.tool
          : 'select',
  );

  /** The shape in point-editing mode, while it still exists on this page. */
  const editingShape = $derived.by(() => {
    const id = editor.editingShapeId;
    const found = id && currentPage ? findElement(currentPage.elements, id)?.element : undefined;
    return found?.type === 'shape' ? found : null;
  });
  $effect(() => {
    if (editor.editingShapeId && !editingShape) editor.editingShapeId = null;
  });
  $effect(() => {
    renderer?.setShapeHandles(editingShape ? { nodes: pageNodes(editingShape) } : null);
  });

  /** The selected balloon whose tails can be dragged (not while typing into it). */
  const tailBalloon = $derived(
    editor.textEdit || editor.crop || pointerTool !== 'select'
      ? null
      : selectedBalloon({
          project: doc.project,
          pageId: editor.currentPageId,
          selection: editor.selectedElementIds,
        }),
  );
  $effect(() => {
    renderer?.setBalloonHandles(tailBalloon ? { tails: tailHandles(tailBalloon) } : null);
  });
  /** The selected focus lines whose center can be dragged. */
  const focusFx = $derived(
    editor.textEdit || editor.crop || pointerTool !== 'select'
      ? null
      : selectedFocus({
          project: doc.project,
          pageId: editor.currentPageId,
          selection: editor.selectedElementIds,
        }),
  );
  $effect(() => {
    renderer?.setFocusHandle(focusFx ? focusCenter(focusFx) : null);
  });
  /** The radial gradient open in the fill picker, with handles for its center and radius. */
  const radialHandle = $derived(
    editor.textEdit ||
      editor.crop ||
      pointerTool !== 'select' ||
      !editor.fillTarget ||
      editor.fillTarget.pageId !== editor.currentPageId
      ? null
      : radialHandleOf(doc.project, editor.fillTarget.pageId, editor.fillTarget.target),
  );
  $effect(() => {
    renderer?.setRadialHandle(radialHandle ? radialHandlePoints(radialHandle) : null);
  });
  let lastPointer: ToolPointer | null = null;

  // Switching tools clears the previous tool's hover feedback.
  $effect(() => {
    void pointerTool;
    untrack(() => {
      tools.cancel();
      tools.leave();
      editor.canvasHint = null;
      hoverCursor = null;
      if (lastPointer && renderer && !handMode) hoverCursor = tools.hover(pointerTool, lastPointer);
    });
  });

  // ---------- keyboard ----------

  /** Nodes and handles Tab jumps to while the keyboard pointer is shown. */
  function pointerStops(): Point[] {
    if (!currentPage) return [];
    if (pointerTool === 'points' && editingShape) return pageNodes(editingShape).map((n) => n.p);
    if (pointerTool !== 'line' && pointerTool !== 'select') return [];
    const { positions } = computeLayout(currentPage.layout, liveArea(settings));
    const nodes = currentPage.layout.nodes
      .filter((n) => visibleNodes === 'all' || visibleNodes.includes(n.id))
      .flatMap((n) => positions.get(n.id) ?? []);
    return [
      ...(tailBalloon ? tailHandles(tailBalloon).flatMap((t) => [t.tip, t.bend]) : []),
      ...(focusFx ? [focusCenter(focusFx)] : []),
      ...(radialHandle
        ? [radialHandlePoints(radialHandle).center, radialHandlePoints(radialHandle).edge]
        : []),
      ...nodes,
    ];
  }

  function pointerStart(): Point {
    if (editingShape) return pageNodes(editingShape)[0]!.p;
    const shape =
      currentPage &&
      computeLayout(currentPage.layout, liveArea(settings)).panels.find(
        (p) => p.id === editor.selectedPanelIds[0],
      );
    if (shape) {
      const xs = shape.face.map((p) => p.x);
      const ys = shape.face.map((p) => p.y);
      return {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
    }
    return { x: settings.width / 2, y: settings.height / 2 };
  }

  const keyboard = new KeyboardPointer({
    editor,
    tools,
    tool: () => pointerTool,
    bounds: () => bleedRect(settings),
    start: pointerStart,
    stops: pointerStops,
  });
  const keyboardAt = $derived(keyboard.at ? worldToScreen(editor.viewTransform, keyboard.at) : null);
  // Back to the select tool (a text was placed, Esc): its arrows move the selection again.
  $effect(() => {
    if (pointerTool === 'select' || pointerTool === 'crop') untrack(() => keyboard.hide());
  });
  $effect(() => {
    if (editor.keyboardPointerRequest) untrack(() => toggleKeyboardPointer());
  });
  function toggleKeyboardPointer() {
    stageEl?.focus({ preventScroll: true });
    if (keyboard.visible) return keyboard.hide();
    keyboard.show();
    announce(tr('Keyboard pointer on: arrows move, Enter clicks, Space drags'));
  }

  const isolatedElement = $derived(
    editor.isolatedGroupId && currentPage
      ? (findElement(currentPage.elements, editor.isolatedGroupId)?.element ?? null)
      : null,
  );
  function objectLabel(o: CanvasObject): string {
    if (o.kind === 'panel') return tr('Panel {0}', o.number);
    if (o.kind === 'divider') return `${tr('Divider')} ${o.number}`;
    return elementLabel(o.element);
  }
  /** The tool was chosen after the last press: arrows move its pointer, not what is still selected. */
  let toolPicked = false;
  $effect(() => {
    void [editor.tool, editor.shapeKind, editor.balloonKind];
    toolPicked = true;
  });
  /** After Esc the next Tab leaves the canvas instead of starting over. */
  let tabLeaves = false;
  /** Tab selects the next thing on the page; past the last one focus moves on as usual. */
  function selectNext(back: boolean): boolean {
    if (!currentPage) return false;
    const objects = canvasObjects(currentPage, settings, isolatedElement);
    const selected =
      editor.selectedElementIds.at(-1) ?? editor.selectedPanelIds.at(-1) ?? editor.selectedEdgeIds.at(-1);
    if (tabLeaves && !selected) return false;
    const next = nextObject(objects, selected ?? null, back);
    if (!next) {
      editor.selectElements([]);
      editor.selectLayout({ panels: [], edges: [] });
      return false;
    }
    if (next.kind === 'element') editor.selectElements([next.id]);
    else if (next.kind === 'panel') editor.selectLayout({ panels: [next.id], edges: [] });
    else editor.selectLayout({ panels: [], edges: [next.id] });
    announce(tr('{0} selected, {1} of {2}', objectLabel(next), objects.indexOf(next) + 1, objects.length));
    return true;
  }

  /** Zooms or moves the image in crop mode. */
  function cropKey(e: KeyboardEvent): boolean {
    const crop = editor.crop;
    const asset = crop ? doc.project.assets[crop.fill.assetId] : undefined;
    if (!crop || !asset) return false;
    const d = arrowStep(e);
    if (d) {
      editor.crop = { ...crop, fill: panImage(crop.fill, crop.frame, d) };
      return true;
    }
    if (e.key !== '+' && e.key !== '-' && e.key !== '=') return false;
    const { x, y, width, height } = crop.frame;
    const pivot = { x: x + width / 2, y: y + height / 2 };
    const factor = e.key === '-' ? 1 / 1.05 : 1.05;
    editor.crop = { ...crop, fill: scaleImageAround(crop.fill, asset, crop.frame, factor, pivot) };
    return true;
  }

  /** Keys while the canvas itself has the focus. Returns true when handled. */
  function canvasKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey || editor.textEdit) return false;
    if (editor.crop) return cropKey(e);
    const d = arrowStep(e);
    if (d) {
      if (editor.tool === 'hand') {
        editor.panBy(-d.x * 20, -d.y * 20);
        return true;
      }
      const drawing = pointerTool !== 'select';
      if (
        !keyboard.visible &&
        (!drawing || (actions.hasSelection && !toolPicked && pointerTool !== 'points'))
      )
        return false;
      keyboard.move(d);
      return true;
    }
    if (e.key === 'Tab') {
      if (keyboard.visible && keyboard.jump(e.shiftKey)) return true;
      if (pointerTool === 'points') return keyboard.jump(e.shiftKey);
      return (
        pointerTool === 'select' && editor.tool === 'select' && !keyboard.visible && selectNext(e.shiftKey)
      );
    }
    if (!keyboard.visible) return false;
    if (e.key === 'Enter') {
      keyboard.click();
      return true;
    }
    if (e.code === 'Space') {
      const multi =
        pointerTool === 'line' ||
        (pointerTool === 'shape' && (editor.shapeKind === 'polygon' || editor.shapeKind === 'path'));
      keyboard.toggle(multi);
      return true;
    }
    if (e.key === 'Escape') {
      keyboard.hide();
      return true;
    }
    return false;
  }

  const isolatedLabel = $derived.by(() => {
    const id = editor.isolatedGroupId;
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    const group = id && page ? findElement(page.elements, id)?.element : undefined;
    return group ? group.name.trim() || 'Group' : null;
  });

  // ---------- typing text ----------

  function startTextEdit(element: TextElement | BalloonElement, isNew: boolean, created = false) {
    const pageId = editor.currentPageId;
    if (!pageId) return;
    actions.finishCrop();
    if (!isNew) editor.selectElements([element.id]);
    editor.textEdit = { pageId, element, isNew, created };
    // Like other editors, the text tools hand over to Select once you type.
    if (editor.tool === 'text' || editor.tool === 'balloon') editor.tool = 'select';
  }

  /** The text being edited as it is now (an existing one may change while typing, e.g. undo). */
  const editingText = $derived.by(() => {
    const edit = editor.textEdit;
    if (!edit || edit.pageId !== editor.currentPageId) return null;
    if (edit.isNew) return edit.element;
    const page = doc.project.pages[edit.pageId];
    const live = page ? findElement(page.elements, edit.element.id)?.element : undefined;
    return live?.type === 'text' || live?.type === 'balloon' ? live : null;
  });

  $effect(() => {
    const edit = editor.textEdit;
    renderer?.setEditingText(edit && !edit.isNew ? edit.element.id : null);
  });

  let typingSession = 0;

  /** Balloons take each change as you type, so their body grows around the text. */
  function typeLive(text: string) {
    const edit = editor.textEdit;
    if (!edit || edit.isNew || edit.element.type !== 'balloon') return;
    doc.run(updateText, {
      pageId: edit.pageId,
      ids: [edit.element.id],
      patch: { text },
      merge: `typing-${typingSession}`,
    });
  }

  function finishTextEdit(text: string | null) {
    typingSession++;
    const edit = editor.textEdit;
    editor.textEdit = null;
    stageEl?.focus({ preventScroll: true });
    if (!edit || text === null) return;
    const { pageId, element, isNew } = edit;
    if (isNew) {
      if (!text.trim()) return;
      const result = doc.run(addElements, { pageId, elements: [{ ...element, text }] });
      if (result) editor.selectElements(result.ids);
      return;
    }
    const current = editingText ?? element;
    if ((current.type === 'text' || edit.created) && !text.trim()) {
      doc.run(removeElements, { pageId, ids: [current.id] });
      return;
    }
    if (text !== current.text) doc.run(updateText, { pageId, ids: [current.id], patch: { text } });
  }

  /**
   * Double-click a group to edit inside it, an image to reframe it, a polygon
   * to edit its points; double-click empty space to step back out of a group.
   */
  function ondblclick(e: MouseEvent) {
    if (!renderer || handMode || pointerTool !== 'select') return;
    const hit = renderer.hitTest(local(e), editor.isolatedGroupId);
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    // Double-clicking the handles of a selected text types into it.
    if (hit?.kind === 'transformer' && actions.editText()) return;
    if (hit?.kind === 'element') {
      const element = page ? findElement(page.elements, hit.id)?.element : undefined;
      if (element?.type === 'group' && !hit.locked) actions.enterGroup(hit.id);
      else if ((element?.type === 'text' || element?.type === 'balloon') && !hit.locked) {
        editor.selectElements([hit.id]);
        startTextEdit(element, false);
      } else if (element?.type === 'shape' && element.fill.type === 'image' && !hit.locked) {
        editor.selectElements([hit.id]);
        actions.startCrop({ kind: 'shape', id: hit.id });
      } else if (
        element?.type === 'shape' &&
        (element.shape === 'polygon' || element.shape === 'path') &&
        !hit.locked
      ) {
        editor.selectElements([hit.id]);
        editor.editingShapeId = hit.id;
      }
    } else if (!hit && editor.isolatedGroupId) {
      actions.exitGroup();
    } else if (!hit && page) {
      const world = screenToWorld(editor.viewTransform, local(e));
      const panelId = panelAt(page.layout, liveArea(settings), world);
      const panel = panelId ? page.layout.panels.find((p) => p.id === panelId) : undefined;
      if (panel?.fill.type === 'image') {
        editor.selectLayout({ panels: [panel.id], edges: [] });
        actions.startCrop({ kind: 'panel', id: panel.id });
      } else if (
        !panel &&
        page.background.type === 'image' &&
        polygonContains(rectPolygon(bleedRect(settings)), world)
      ) {
        actions.startCrop({ kind: 'background' });
      }
    }
  }

  // ---------- image drops ----------

  const ASSET_TYPE = 'application/x-cbpm-asset';
  const carriesImage = (e: DragEvent) =>
    !!e.dataTransfer && (e.dataTransfer.types.includes(ASSET_TYPE) || e.dataTransfer.types.includes('Files'));

  /**
   * Where an image dropped at this point goes: into a frame shape or a panel,
   * or (on the gutter, outside the panels, or with Shift) onto the page as a
   * floating image. Ctrl puts it in the page background.
   */
  function dropTargetAt(e: DragEvent): DropTarget | null {
    const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
    if (!renderer || !page) return null;
    const screen = local(e);
    const world = screenToWorld(editor.viewTransform, screen);
    if (e.ctrlKey || e.metaKey) {
      return polygonContains(rectPolygon(bleedRect(settings)), world) ? { kind: 'background' } : null;
    }
    if (e.shiftKey) return { kind: 'float' };
    const hit = renderer.hitTest(screen);
    if (hit?.kind === 'element' && !hit.locked) {
      const element = findElement(page.elements, hit.id)?.element;
      if (
        element?.type === 'shape' &&
        element.closed &&
        (element.actsAsPanel || element.fill.type === 'image')
      ) {
        return { kind: 'shape', id: element.id };
      }
    }
    if (!hit || hit.kind !== 'element' || hit.layer === 'below') {
      // The panel as drawn: the gutter between panels counts as empty.
      const shape = computePanels(page.layout, settings).find((p) => polygonContains(p.polygon, world));
      if (shape) return { kind: 'panel', id: shape.id };
    }
    return { kind: 'float' };
  }

  function ondragover(e: DragEvent) {
    if (!carriesImage(e) || editor.crop) return;
    const target = dropTargetAt(e);
    editor.dropTarget = target;
    if (!target) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }

  function ondragleave(e: DragEvent) {
    if (!stageEl?.contains(e.relatedTarget as Node | null)) editor.dropTarget = null;
  }

  async function ondrop(e: DragEvent) {
    const target = editor.dropTarget ?? (carriesImage(e) ? dropTargetAt(e) : null);
    editor.dropTarget = null;
    const pageId = editor.currentPageId;
    if (!target || !pageId || !e.dataTransfer) return;
    e.preventDefault();
    let assetId = e.dataTransfer.getData(ASSET_TYPE) as AssetId | '';
    if (!assetId) {
      const [first] = await assets.importFiles(doc, Array.from(e.dataTransfer.files));
      if (!first) return;
      assetId = first.id;
    }
    if (!doc.project.assets[assetId]) return;
    if (target.kind === 'float')
      placeFloating(pageId, assetId, screenToWorld(editor.viewTransform, local(e)));
    else placeImage(pageId, target, createImageFill(assetId));
  }

  /** A floating image at its natural size (at most half the page each way), centered on `at`. */
  function placeFloating(pageId: PageId, assetId: AssetId, at: Point) {
    const asset = doc.project.assets[assetId];
    if (!asset) return;
    const size = floatingImageSize(asset, settings.dpi, {
      width: settings.width * FLOATING_IMAGE_SHARE,
      height: settings.height * FLOATING_IMAGE_SHARE,
    });
    const element = createImageElement(
      { x: at.x - size.width / 2, y: at.y - size.height / 2, ...size },
      asset,
    );
    const result = doc.run(addElements, { pageId, elements: [element] });
    if (result) editor.selectElements(result.ids);
  }

  function placeImage(pageId: string, target: ImageTarget, image: ImageFill) {
    const page = doc.project.pages[pageId as never];
    if (!page) return;
    if (target.kind === 'panel') {
      doc.run(setPanelImage, { pageId: page.id, panelId: target.id, image });
      editor.selectLayout({ panels: [target.id], edges: [] });
      editor.selectElements([]);
    } else {
      doc.run(setImageFill, { pageId: page.id, target, image });
      if (target.kind === 'shape') editor.selectElements([target.id]);
    }
  }

  // ---------- crop mode ----------

  type CropAction = 'cover' | 'contain' | 'center' | 'reset' | 'flipX' | 'flipY';
  function cropAction(action: CropAction) {
    const crop = editor.crop;
    const asset = crop ? doc.project.assets[crop.fill.assetId] : undefined;
    if (!crop || !asset) return;
    const f = crop.fill;
    const fill =
      action === 'cover'
        ? coverImage(f)
        : action === 'contain'
          ? containImage(f, asset, crop.frame)
          : action === 'center'
            ? centerImage(f)
            : action === 'reset'
              ? resetImage(f)
              : action === 'flipX'
                ? { ...f, flipX: !f.flipX }
                : { ...f, flipY: !f.flipY };
    editor.crop = { ...crop, fill };
  }

  // ---------- spread view and onion skin ----------

  const pageImages = getPageImageContext();
  const readingOrder = $derived(orderedPageIds(doc.project));
  /** The page facing the current one in spread view, and the side it is on. */
  const facing = $derived.by(() => {
    const id = editor.currentPageId;
    if (!editor.spread || !id) return null;
    return facingPage(readingOrder, id, settings.readingDirection, settings.firstPageAlone);
  });
  const onionPage = $derived.by(() => {
    const id = editor.currentPageId;
    if (editor.onionSkin === 'off' || !id) return null;
    const i = readingOrder.indexOf(id);
    return readingOrder[editor.onionSkin === 'previous' ? i - 1 : i + 1] ?? null;
  });
  /** A page's trim rectangle on screen, `slot` pages to the right of the current one. */
  function pageScreenRect(slot: number) {
    const v = editor.viewTransform;
    return {
      left: slot * settings.width * v.zoom + v.x,
      top: v.y,
      width: settings.width * v.zoom,
      height: settings.height * v.zoom,
    };
  }
  const facingRect = $derived(facing ? pageScreenRect(facing.side === 'right' ? 1 : -1) : null);
  const facingUrl = $derived(facing && facingRect ? pageImages.url(facing.page, facingRect.width) : null);
  const facingNumber = $derived(facing ? readingOrder.indexOf(facing.page) + 1 : 0);
  const onionUrl = $derived(onionPage ? pageImages.url(onionPage, settings.width * editor.zoom) : null);

  /** Makes the facing page the current one without moving the spread on screen. */
  function openFacing() {
    const f = facing;
    if (!f) return;
    const dx = (f.side === 'right' ? 1 : -1) * settings.width * editor.zoom;
    const manual = editor.zoomMode === 'manual';
    const view = editor.viewTransform;
    editor.openPage(f.page);
    if (manual) editor.setView({ ...view, x: view.x + dx });
  }

  // Fitting frames the page with its bleed (and the facing page in spread view); refit when either changes.
  $effect(() => {
    const own = bleedRect(settings);
    const side = facing?.side;
    editor.contentRect =
      side === 'right'
        ? { ...own, width: own.width + settings.width }
        : side === 'left'
          ? { ...own, x: own.x - settings.width, width: own.width + settings.width }
          : own;
    untrack(() => editor.applyFit());
  });

  // ---------- pointer pipeline ----------

  // Plain bookkeeping for active touches; nothing renders from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const touches = new Map<number, Point>();
  let pinch: { distance: number; zoom: number } | null = null;

  function local(e: { clientX: number; clientY: number }): Point {
    const r = stageEl!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function pointer(e: PointerEvent): ToolPointer {
    const screen = local(e);
    return {
      pointerId: e.pointerId,
      screen,
      world: screenToWorld(editor.viewTransform, screen),
      button: e.button,
      pointerType: e.pointerType,
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.ctrlKey || e.metaKey,
    };
  }

  $effect(() => {
    const el = stageEl;
    if (!el) return;
    const onwheel = (e: WheelEvent) => {
      e.preventDefault();
      const crop = editor.crop;
      const asset = crop ? doc.project.assets[crop.fill.assetId] : undefined;
      if (crop && asset && !(e.ctrlKey || e.metaKey)) {
        // In crop mode the wheel zooms the image around the pointer.
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
        const pivot = toFrameSpace(crop, screenToWorld(editor.viewTransform, local(e)));
        editor.crop = { ...crop, fill: scaleImageAround(crop.fill, asset, crop.frame, factor, pivot) };
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        // Trackpad pinch arrives as Ctrl+wheel with small deltas.
        editor.zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)), local(e));
      } else {
        const unit = e.deltaMode === 1 ? 16 : 1;
        const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        editor.panBy(-dx * unit, -dy * unit);
      }
    };
    el.addEventListener('wheel', onwheel, { passive: false });
    return () => el.removeEventListener('wheel', onwheel);
  });

  function onpointerdown(e: PointerEvent) {
    keyboard.hide();
    toolPicked = false;
    tabLeaves = false;
    modHeld = e.ctrlKey || e.metaKey;
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, local(e));
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinch = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: editor.zoom };
        tools.cancel();
        panning = false;
        return;
      }
    }
    if (e.button === 2) return;
    stageEl?.focus({ preventScroll: true });
    const tool: CanvasToolId =
      handMode || e.button === 1 || e.pointerType === 'touch' || editor.tool === 'hand'
        ? 'hand'
        : pointerTool;
    tools.down(tool, pointer(e));
    if (tools.busy) {
      if (tool === 'hand') {
        e.preventDefault();
        panning = true;
      }
      stageEl?.setPointerCapture(e.pointerId);
    }
  }

  function onpointermove(e: PointerEvent) {
    modHeld = e.ctrlKey || e.metaKey;
    if (!keyboard.pressed && (e.movementX || e.movementY)) keyboard.hide();
    const p = local(e);
    screenCursor = p;
    editor.cursor = screenToWorld(editor.viewTransform, p);
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      const prev = touches.get(e.pointerId)!;
      touches.set(e.pointerId, p);
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()];
        const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
        editor.panBy((p.x - prev.x) / 2, (p.y - prev.y) / 2);
        editor.zoomTo((pinch.zoom * distance) / pinch.distance, mid);
        return;
      }
    }
    if (tools.busy) {
      tools.move(pointer(e));
      return;
    }
    // Hover feedback from the active tool.
    if (!handMode && renderer && e.pointerType !== 'touch') {
      lastPointer = pointer(e);
      hoverCursor = tools.hover(pointerTool, lastPointer);
    }
  }

  function endPointer(e: PointerEvent) {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (e.type === 'pointercancel') tools.cancel();
    else tools.up(pointer(e));
    if (!tools.busy) panning = false;
  }

  let menuNode = $state<NodeId | null>(null);
  /** The menu key or Shift+F10 was pressed: the menu is for the selection, wherever the pointer is. */
  let keyboardMenu = false;

  function oncontextmenu(e: MouseEvent) {
    e.preventDefault();
    if (!renderer || handMode) return;
    tools.cancel();
    if (keyboardMenu) {
      keyboardMenu = false;
      const r = stageEl!.getBoundingClientRect();
      const at = worldToScreen(editor.viewTransform, pointerStart());
      menuNode = null;
      menu = { open: true, x: r.left + at.x, y: r.top + at.y };
      return;
    }
    const world = screenToWorld(editor.viewTransform, local(e));
    const node =
      currentPage && pointerTool === 'select' && !editor.isolatedGroupId
        ? nodeAt(currentPage.layout, liveArea(settings), world, 7 / editor.zoom, visibleNodes)
        : null;
    menuNode = node;
    if (node) {
      stageEl?.focus({ preventScroll: true });
      menu = { open: true, x: e.clientX, y: e.clientY };
      return;
    }
    const hit = renderer.hitTest(local(e), editor.isolatedGroupId);
    if (hit?.kind === 'element' && !editor.selectedElementIds.includes(hit.id))
      editor.selectElements([hit.id]);
    else if (!hit || hit.kind !== 'element') {
      if (hit?.kind !== 'transformer') editor.selectElements([]);
      // A right-click on a panel selects it, so its image can be edited from the menu.
      if (!hit && currentPage && pointerTool === 'select') {
        const panelId = panelAt(currentPage.layout, liveArea(settings), world);
        if (panelId && !editor.selectedPanelIds.includes(panelId))
          editor.selectLayout({ panels: [panelId], edges: [] });
      }
    }
    stageEl?.focus({ preventScroll: true });
    menu = { open: true, x: e.clientX, y: e.clientY };
  }

  function nodeMenuItems(id: NodeId): MenuItem[] {
    const pageId = editor.currentPageId;
    const node = currentPage?.layout.nodes.find((n) => n.id === id);
    if (!pageId || !node) return [];
    return [
      {
        kind: 'label',
        label:
          node.constraint.type === 'edge'
            ? 'T-junction'
            : node.constraint.type === 'border'
              ? 'Border node'
              : 'Corner node',
      },
      {
        label: node.locked ? 'Unlock node' : 'Lock node',
        icon: node.locked ? LockOpen : Lock,
        run: () => doc.run(setNodeLock, { pageId, nodeIds: [id], locked: !node.locked }),
      },
      {
        label: 'Detach from divider',
        icon: Unlink,
        disabled: node.constraint.type !== 'edge',
        run: () => doc.run(detachLayoutNode, { pageId, nodeId: id }),
      },
      { kind: 'separator' },
      {
        label: 'Delete node',
        icon: Trash2,
        danger: true,
        run: () => doc.run(deleteLayoutNode, { pageId, nodeId: id }),
      },
    ];
  }

  const menuItems = $derived.by((): MenuItem[] =>
    menu.open ? (menuNode ? nodeMenuItems(menuNode) : elementMenuItems(actions)) : [],
  );

  function stopEditingShape() {
    if (!editor.editingShapeId) return false;
    editor.editingShapeId = null;
    return true;
  }

  function onkey(e: KeyboardEvent, down: boolean) {
    modHeld = e.ctrlKey || e.metaKey;
    const target = e.target as HTMLElement | null;
    if (down && e.key === 'Escape' && (tools.cancel() || stopEditingShape() || actions.finishCrop())) {
      keyboard.pressed = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (
      target?.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="listbox"], [role="tree"]',
      )
    )
      return;
    // Enter and Backspace go to the active tool first (finishing or trimming a line).
    if (
      down &&
      (e.key === 'Enter' || e.key === 'Backspace') &&
      editor.view === 'canvas' &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      if (tools.key(pointerTool, e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }
    if (down && target === stageEl && editor.view === 'canvas') {
      if (e.key === 'Escape') tabLeaves = !actions.hasSelection && !editor.hasLayoutSelection;
      else if (e.key !== 'Tab' && e.key !== 'Shift') tabLeaves = false;
      keyboardMenu = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
      if (canvasKey(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }
    // Tab flips the split tool between horizontal and vertical cuts.
    if (
      down &&
      e.key === 'Tab' &&
      editor.tool === 'split' &&
      editor.view === 'canvas' &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      editor.splitVertical = !editor.splitVertical;
      if (keyboard.visible) keyboard.move({ x: 0, y: 0 });
      else if (lastPointer && renderer) hoverCursor = tools.hover('split', lastPointer);
      return;
    }
    if (e.code === 'Space') {
      spaceHeld = down;
      if (down) e.preventDefault();
    }
  }

  $effect(() => {
    const keydown = (e: KeyboardEvent) => onkey(e, true);
    const keyup = (e: KeyboardEvent) => onkey(e, false);
    // Capture so Escape cancels a drag before the global shortcuts see it.
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('keyup', keyup, true);
    return () => {
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('keyup', keyup, true);
    };
  });

  // ---------- guides from rulers ----------

  function startGuide(axis: GuideAxis, e: PointerEvent) {
    if (!editor.currentPageId || !stageEl) return;
    e.preventDefault();
    const ruler = e.currentTarget as HTMLElement;
    ruler.setPointerCapture(e.pointerId);
    const positionOf = (ev: PointerEvent) => {
      const w = screenToWorld(editor.viewTransform, local(ev));
      return Math.round((axis === 'vertical' ? w.x : w.y) * 10) / 10;
    };
    const inside = (ev: PointerEvent) => {
      const p = local(ev);
      return axis === 'vertical' ? p.x >= 0 : p.y >= 0;
    };
    const move = (ev: PointerEvent) => {
      renderer?.setPreviewGuide(inside(ev) ? { axis, position: positionOf(ev) } : null);
      onpointermove(ev);
    };
    const up = (ev: PointerEvent) => {
      ruler.removeEventListener('pointermove', move);
      ruler.removeEventListener('pointerup', up);
      ruler.removeEventListener('pointercancel', up);
      renderer?.setPreviewGuide(null);
      if (ev.type === 'pointerup' && inside(ev) && editor.currentPageId) {
        doc.run(addGuide, {
          scope: editor.guideScope,
          pageId: editor.currentPageId,
          axis,
          position: positionOf(ev),
        });
      }
    };
    ruler.addEventListener('pointermove', move);
    ruler.addEventListener('pointerup', up);
    ruler.addEventListener('pointercancel', up);
  }
</script>

<svelte:window onblur={() => (spaceHeld = false)} />

<div class="canvas-area" class:no-rulers={!editor.rulers}>
  {#if showPerf && renderer}<PerfOverlay {renderer} />{/if}
  {#if editor.rulers}
    <div class="corner" aria-hidden="true"></div>
    <div class="top">
      <Ruler
        orientation="horizontal"
        length={size.width}
        origin={editor.panX}
        zoom={editor.zoom}
        unit={settings.unit}
        dpi={settings.dpi}
        marker={screenCursor?.x ?? null}
        onpointerdown={(e) => startGuide('horizontal', e)}
      />
    </div>
    <div class="left">
      <Ruler
        orientation="vertical"
        length={size.height}
        origin={editor.panY}
        zoom={editor.zoom}
        unit={settings.unit}
        dpi={settings.dpi}
        marker={screenCursor?.y ?? null}
        onpointerdown={(e) => startGuide('vertical', e)}
      />
    </div>
  {/if}
  <div class="page-overlays">
    <AgentHighlight />
    {#if onionUrl}
      {@const r = pageScreenRect(0)}
      <img
        class="onion"
        src={onionUrl}
        alt=""
        data-testid="onion-skin"
        style:left="{r.left}px"
        style:top="{r.top}px"
        style:width="{r.width}px"
        style:height="{r.height}px"
      />
    {/if}
    {#if facing && facingRect}
      <button
        type="button"
        class="facing"
        data-testid="facing-page"
        aria-label={tr('Edit page {0} (facing page)', facingNumber)}
        style:left="{facingRect.left}px"
        style:top="{facingRect.top}px"
        style:width="{facingRect.width}px"
        style:height="{facingRect.height}px"
        onpointerdown={(e) => e.stopPropagation()}
        onwheel={(e) => {
          // Zoom and pan as over the rest of the canvas.
          e.preventDefault();
          stageEl?.dispatchEvent(new WheelEvent('wheel', e));
        }}
        onclick={openFacing}
      >
        {#if facingUrl}<img src={facingUrl} alt="" />{/if}
        <span class="facing-label">{tr('Page {0}', facingNumber)}</span>
      </button>
    {/if}
  </div>
  <!-- The canvas takes keyboard focus for its shortcuts (arrows nudge, Delete, Ctrl+C...). -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    bind:this={stageEl}
    class="stage"
    class:hand={handMode}
    class:panning
    style:cursor={handMode || panning ? undefined : hoverCursor}
    role="application"
    aria-label={tr('Page canvas')}
    aria-describedby="canvas-keys"
    tabindex="0"
    {onpointerdown}
    {oncontextmenu}
    {ondblclick}
    {ondragover}
    {ondragleave}
    {ondrop}
    {onpointermove}
    onpointerup={endPointer}
    onpointercancel={endPointer}
    onpointerleave={() => {
      editor.cursor = null;
      screenCursor = null;
      lastPointer = null;
      if (!tools.busy) tools.leave();
    }}
  ></div>
  <p id="canvas-keys" class="visually-hidden">
    {tr(
      'Tab selects the panels, elements and dividers of the page in turn; arrows move the selected one. With a drawing tool, arrows move a pointer, Enter clicks and Space starts or ends a drag. Esc, then Tab leaves the canvas.',
    )}
  </p>
  {#if keyboardAt && stageEl}
    <div
      class="key-pointer"
      class:pressed={keyboard.pressed}
      data-testid="keyboard-pointer"
      aria-hidden="true"
      style:left="{stageEl.offsetLeft + keyboardAt.x}px"
      style:top="{stageEl.offsetTop + keyboardAt.y}px"
    ></div>
  {/if}
  {#if editingText && stageEl}
    {#key editor.textEdit}
      <TextEditor
        element={editingText}
        view={editor.viewTransform}
        origin={{ x: stageEl.offsetLeft, y: stageEl.offsetTop }}
        onfinish={finishTextEdit}
        oninput={typeLive}
      />
    {/key}
  {/if}
  {#if editor.crop}
    <div class="crop-bar" role="toolbar" aria-label={tr('Crop image')}>
      <Button size="sm" variant="ghost" onclick={() => cropAction('cover')}>{tr('Fill')}</Button>
      <Button size="sm" variant="ghost" onclick={() => cropAction('contain')}>{tr('Fit')}</Button>
      <Button size="sm" variant="ghost" onclick={() => cropAction('center')}>{tr('Center')}</Button>
      <Button size="sm" variant="ghost" onclick={() => cropAction('reset')}>{tr('Reset')}</Button>
      <IconButton
        icon={FlipHorizontal2}
        size="sm"
        label={tr('Flip horizontally')}
        onclick={() => cropAction('flipX')}
      />
      <IconButton
        icon={FlipVertical2}
        size="sm"
        label={tr('Flip vertically')}
        onclick={() => cropAction('flipY')}
      />
      <Button size="sm" variant="primary" onclick={() => actions.finishCrop()}>{tr('Done')}</Button>
    </div>
  {/if}
  {#if editor.crop}
    <div class="tool-hint" role="status">
      {tr('Drag to move · corners to scale · round handle to rotate · wheel to zoom ·')}
      <Kbd>Esc</Kbd>
      {tr('done')}
    </div>
  {:else if editor.dropTarget}
    <div class="tool-hint" role="status">
      {editor.dropTarget.kind === 'background'
        ? tr('Drop to use as the page background')
        : editor.dropTarget.kind === 'float'
          ? tr('Drop to place a floating image · Ctrl-drop for the page background')
          : editor.dropTarget.kind === 'panel'
            ? tr('Drop to fill this panel · Shift-drop to float it on top')
            : tr('Drop to fill this frame · Shift-drop to float it on top')}
    </div>
  {:else if editor.canvasHint}
    <div class="tool-hint" role="status">{tx(editor.canvasHint)}</div>
  {:else if editor.tool === 'split'}
    <div class="tool-hint" role="status">
      {tr('Click a panel to split it {0} ·', editor.splitVertical ? tr('vertically') : tr('horizontally'))}
      <Kbd>Tab</Kbd>
      {tr('switch · drag for an angle')}
    </div>
  {:else if editor.tool === 'line'}
    <div class="tool-hint" role="status">{tr('Click on the border or a divider to start a line')}</div>
  {:else if editingShape}
    <div class="tool-hint" role="status">
      {tr('Drag points and handles ·')}
      <Kbd>Alt</Kbd>
      {tr('click a point to delete it ·')}
      <Kbd>Esc</Kbd>
      {tr('done')}
    </div>
  {:else if editingText}
    <div class="tool-hint" role="status">
      {tr('Type your text ·')}
      <Kbd>Enter</Kbd>
      {tr('new line ·')}
      <Kbd>Esc</Kbd>
      {tr('or click outside to finish')}
    </div>
  {:else if editor.tool === 'text'}
    <div class="tool-hint" role="status">
      {tr('Click to type · drag to draw a text box · click a text or balloon to edit it')}
    </div>
  {:else if editor.tool === 'balloon'}
    <div class="tool-hint" role="status">
      {tr('Click to add a balloon that fits its text · drag for a fixed size · click a balloon to edit it')}
    </div>
  {:else if tailBalloon && tailBalloon.tails.length}
    <div class="tool-hint" role="status">
      {tr('Drag the dot to point the tail · drag the ring to bend it ·')}
      <Kbd>Alt</Kbd>
      {tr('click the dot to remove it')}
    </div>
  {:else if editor.tool === 'shape'}
    <div class="tool-hint" role="status">
      {editor.shapeKind === 'polygon'
        ? tr('Click to place corners')
        : editor.shapeKind === 'path'
          ? tr('Click for corners, drag for curves')
          : tr('Drag to draw · Shift for square · Alt from the center · click for a default size')}
    </div>
  {/if}
  {#if isolatedLabel}
    <div class="isolation" role="status">
      <span>{tr('Editing')} <strong>{isolatedLabel}</strong></span>
      <Button size="sm" variant="ghost" onclick={() => actions.exitGroup()}>
        {tr('Done')}
        <Kbd>Esc</Kbd>
      </Button>
    </div>
  {/if}
</div>

<ContextMenu bind:open={menu.open} x={menu.x} y={menu.y} items={menuItems} label={tr('Canvas actions')} />

<style>
  .canvas-area {
    position: relative;
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr);
    grid-template-rows: 20px minmax(0, 1fr);
    background: var(--color-backdrop);
  }
  .canvas-area.no-rulers {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }
  .corner {
    background: var(--color-surface);
    border-right: 1px solid var(--color-border);
    border-bottom: 1px solid var(--color-border);
  }
  .top,
  .left {
    overflow: hidden;
  }
  .page-overlays {
    grid-column: -2 / -1;
    grid-row: -2 / -1;
    position: relative;
    z-index: 1;
    overflow: hidden;
    pointer-events: none;
  }
  .onion {
    position: absolute;
    opacity: 0.28;
    mix-blend-mode: multiply;
  }
  .facing {
    position: absolute;
    padding: 0;
    border: none;
    background: var(--color-paper);
    box-shadow: var(--shadow-md);
    cursor: pointer;
    pointer-events: auto;
  }
  .facing img {
    display: block;
    width: 100%;
    height: 100%;
  }
  .facing::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--color-overlay);
    opacity: 0.25;
    transition: opacity 0.15s;
  }
  .facing:hover::after,
  .facing:focus-visible::after {
    opacity: 0;
  }
  .facing-label {
    position: absolute;
    left: 50%;
    bottom: calc(100% + var(--space-3));
    transform: translateX(-50%);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .key-pointer {
    position: absolute;
    z-index: 2;
    width: 23px;
    height: 23px;
    margin: -11px 0 0 -11px;
    border-radius: var(--radius-full);
    border: 2px solid var(--color-selection);
    background:
      linear-gradient(var(--color-selection), var(--color-selection)) center / 1px 100% no-repeat,
      linear-gradient(var(--color-selection), var(--color-selection)) center / 100% 1px no-repeat;
    box-shadow: 0 0 0 1px var(--color-paper);
    pointer-events: none;
  }
  .key-pointer.pressed {
    border-width: 5px;
  }
  .stage:focus-visible {
    outline-offset: -2px;
  }
  .stage {
    /* Shares its cell with the page overlays (facing page, onion skin). */
    grid-column: -2 / -1;
    grid-row: -2 / -1;
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    touch-action: none;
  }
  .stage.hand {
    cursor: grab;
  }
  .stage.panning {
    cursor: grabbing;
  }
  .crop-bar {
    position: absolute;
    top: calc(20px + var(--space-4));
    left: 50%;
    transform: translateX(-50%);
    z-index: 2;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: var(--color-surface);
    box-shadow: var(--shadow-md);
  }
  .isolation {
    position: absolute;
    top: calc(20px + var(--space-4));
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-5);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: var(--color-surface);
    box-shadow: var(--shadow-md);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .tool-hint {
    position: absolute;
    bottom: var(--space-5);
    left: 50%;
    transform: translateX(-50%);
    padding: var(--space-2) var(--space-5);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: var(--color-surface);
    box-shadow: var(--shadow-md);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    white-space: nowrap;
    pointer-events: none;
  }
  .isolation strong {
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .stage:focus {
    outline: none;
  }
  .stage:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -2px;
  }
</style>
