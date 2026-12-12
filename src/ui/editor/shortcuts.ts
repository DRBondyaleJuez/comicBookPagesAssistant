import { moveDivider, removeDividers } from '@core/commands';
import type { DocumentState } from '../stores/document.svelte';
import { keymap } from '../stores/keymap.svelte';
import type { EditorState } from '../stores/editor.svelte';
import type { ElementActions } from './elementActions';
import { arrowStep } from './keyboardPointer.svelte';
import { SHAPE_KINDS, TOOLS } from './tools';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}

/** Widgets that use arrows, Delete or Ctrl+A themselves. */
function ownsKeys(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest(
    '[role="listbox"], [role="tree"], [role="menu"], [role="dialog"], [role="tablist"], [role="radiogroup"]',
  );
}

/** Shortcuts that act on the selected elements of the current page. */
function elementShortcut(
  e: KeyboardEvent,
  id: string | null,
  editor: EditorState,
  actions: ElementActions,
): boolean {
  if (editor.view !== 'canvas' || isTyping(e.target) || ownsKeys(e.target)) return false;
  switch (id) {
    case 'arrange.forward':
    case 'arrange.backward':
    case 'arrange.front':
    case 'arrange.back':
      actions.reorder(
        id === 'arrange.forward'
          ? 'forward'
          : id === 'arrange.backward'
            ? 'backward'
            : id === 'arrange.front'
              ? 'front'
              : 'back',
      );
      return actions.hasSelection;
    case 'arrange.group':
      if (!actions.hasSelection) return false;
      actions.group();
      return true;
    case 'arrange.ungroup':
      if (!actions.canUngroup) return false;
      actions.ungroup();
      return true;
    case 'arrange.lock':
      if (!actions.hasSelection) return false;
      actions.toggleLock();
      return true;
    case 'arrange.hide':
      if (!actions.hasSelection) return false;
      actions.hide();
      return true;
    case 'edit.selectAll':
      actions.selectAll();
      return true;
    case 'edit.copy':
      return actions.copy();
    case 'edit.cut':
      if (!actions.hasSelection) return false;
      actions.cut();
      return true;
    case 'edit.paste':
      if (!actions.canPaste) return false;
      actions.paste();
      return true;
    case 'edit.duplicate':
      if (!actions.hasSelection) return false;
      actions.duplicate();
      return true;
  }
  // Fixed keys below: no modifiers other than Shift.
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key === 'Escape' && !actions.hasSelection && editor.isolatedGroupId) {
    actions.exitGroup();
    return true;
  }
  if (!actions.hasSelection) return false;
  const step = e.shiftKey ? 10 : 1;
  switch (e.key) {
    case 'Escape':
      actions.clear();
      return true;
    case 'Delete':
    case 'Backspace':
      actions.delete();
      return true;
    case 'ArrowLeft':
      actions.nudge(-step, 0);
      return true;
    case 'ArrowRight':
      actions.nudge(step, 0);
      return true;
    case 'ArrowUp':
      actions.nudge(0, -step);
      return true;
    case 'ArrowDown':
      actions.nudge(0, step);
      return true;
  }
  return false;
}

/** Shortcuts for selected panels and dividers. */
function layoutShortcut(e: KeyboardEvent, doc: DocumentState, editor: EditorState): boolean {
  if (editor.view !== 'canvas' || !editor.hasLayoutSelection || isTyping(e.target) || ownsKeys(e.target))
    return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key === 'Escape') {
    editor.selectLayout({ panels: [], edges: [] });
    return true;
  }
  if (
    (e.key === 'Delete' || e.key === 'Backspace') &&
    editor.selectedEdgeIds.length &&
    editor.currentPageId
  ) {
    doc.run(removeDividers, { pageId: editor.currentPageId, edgeIds: editor.selectedEdgeIds });
    editor.selectLayout({ edges: [] });
    return true;
  }
  const step = arrowStep(e);
  const edgeId = editor.selectedEdgeIds[0];
  if (step && edgeId && editor.currentPageId) {
    doc.run(moveDivider, {
      pageId: editor.currentPageId,
      edgeId,
      dx: step.x,
      dy: step.y,
      keepAngle: true,
      merge: `nudge:${edgeId}`,
    });
    return true;
  }
  return false;
}

/** Global editor shortcuts. Returns true when the event was handled. */
export function handleShortcut(
  e: KeyboardEvent,
  doc: DocumentState,
  editor: EditorState,
  actions?: ElementActions,
): boolean {
  // A modal dialog (image editor, settings) keeps its keys to itself: Escape
  // closes it without clearing the selection, Ctrl+Z doesn't undo behind it.
  if ((e.target as HTMLElement | null)?.closest?.('dialog[open]')) return false;
  const typing = isTyping(e.target);
  const hit = keymap.match(e);
  // Single keys (V, ?, Shift+1) never fire while typing in a field.
  const id = hit && !(hit.plain && typing) ? hit.id : null;

  switch (id) {
    case 'edit.undo':
      // Let text fields keep their own undo while typing.
      if (typing) return false;
      // Undo in crop mode drops the unsaved framing instead.
      if (!actions?.cancelCrop()) doc.undo();
      return true;
    case 'edit.redo':
      if (typing) return false;
      doc.redo();
      return true;
    case 'palette.open':
      editor.paletteOpen = true;
      return true;
    case 'help.shortcuts':
      editor.shortcutsOpen = true;
      return true;
    case 'find.open':
      editor.findOpen = true;
      return true;
    case 'console.toggle':
      editor.consoleOpen = !editor.consoleOpen;
      return true;
    case 'export.open':
      editor.exportOpen = true;
      return true;
    case 'view.zoomIn':
      editor.zoomBy(1.25);
      return true;
    case 'view.zoomOut':
      editor.zoomBy(1 / 1.25);
      return true;
    case 'view.fit':
      editor.fit();
      return true;
    case 'view.fitWidth':
      editor.fitToWidth();
      return true;
    case 'view.actualSize':
      editor.zoomToPercent(1);
      return true;
  }
  const mod = e.ctrlKey || e.metaKey;
  // Enter types into the selected text or balloon, or reframes the selected panel's or frame's image.
  if (e.key === 'Enter' && !mod && !e.altKey && !typing && editor.view === 'canvas' && actions) {
    if (!editor.crop && actions.editText()) return true;
    const target = editor.crop ? null : actions.selectedImageTarget;
    if (editor.crop) return actions.finishCrop();
    if (target) return actions.startCrop(target);
  }
  if (id === 'image.edit' && editor.view === 'canvas' && actions?.editImage()) return true;
  if (layoutShortcut(e, doc, editor)) return true;
  if (actions && elementShortcut(e, id, editor, actions)) return true;
  if (!id) return false;

  if (id === 'view.reader') {
    editor.readerOpen = true;
    return true;
  }
  if (id === 'file.saveVersion') {
    editor.inspectorTab = 'history';
    editor.saveVersionRequest++;
    return true;
  }
  if (id === 'fx.gallery' && editor.view === 'canvas') {
    editor.fxOpen = !editor.fxOpen;
    if (editor.fxOpen) editor.templatesOpen = editor.assetsOpen = false;
    return true;
  }
  if (editor.view === 'canvas' && (id === 'view.spread' || id === 'view.onion' || id === 'view.overview')) {
    if (id === 'view.spread') editor.spread = !editor.spread;
    else if (id === 'view.onion') editor.onionSkin = editor.onionSkin === 'off' ? 'previous' : 'off';
    else editor.overviewOpen = !editor.overviewOpen;
    editor.persistLayout();
    return true;
  }
  if (id === 'canvas.pointer' && editor.view === 'canvas') {
    editor.keyboardPointerRequest++;
    return true;
  }
  if (id === 'view.nodes' && editor.view === 'canvas') {
    editor.toggleNodes();
    return true;
  }
  const shape = SHAPE_KINDS.find((k) => `shape.${k.kind}` === id);
  if (shape && editor.view === 'canvas') {
    editor.shapeKind = shape.kind;
    editor.tool = 'shape';
    return true;
  }
  const tool = TOOLS.find((t) => `tool.${t.id}` === id && !t.comingIn);
  if (tool) {
    editor.tool = tool.id;
    return true;
  }
  return false;
}
