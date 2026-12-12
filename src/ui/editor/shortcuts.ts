import { removeDividers } from '@core/commands';
import type { DocumentState } from '../stores/document.svelte';
import type { EditorState } from '../stores/editor.svelte';
import type { ElementActions } from './elementActions';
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
function elementShortcut(e: KeyboardEvent, editor: EditorState, actions: ElementActions): boolean {
  if (editor.view !== 'canvas' || isTyping(e.target) || ownsKeys(e.target) || e.altKey) return false;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod) {
    if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
      const up = e.code === 'BracketRight';
      actions.reorder(e.shiftKey ? (up ? 'front' : 'back') : up ? 'forward' : 'backward');
      return actions.hasSelection;
    }
    if (key === 'g') {
      if (e.shiftKey ? !actions.canUngroup : !actions.hasSelection) return false;
      if (e.shiftKey) actions.ungroup();
      else actions.group();
      return true;
    }
    if (e.shiftKey) {
      if (key === 'l' && actions.hasSelection) actions.toggleLock();
      else if (key === 'h' && actions.hasSelection) actions.hide();
      else return false;
      return true;
    }
    switch (key) {
      case 'a':
        actions.selectAll();
        return true;
      case 'c':
        return actions.copy();
      case 'x':
        if (!actions.hasSelection) return false;
        actions.cut();
        return true;
      case 'v':
        if (!actions.canPaste) return false;
        actions.paste();
        return true;
      case 'd':
        if (!actions.hasSelection) return false;
        actions.duplicate();
        return true;
    }
    return false;
  }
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
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();

  if (mod && key === 'z') {
    // Let text fields keep their own undo while typing.
    if (isTyping(e.target)) return false;
    // Undo in crop mode drops the unsaved framing instead.
    if (!e.shiftKey && actions?.cancelCrop()) return true;
    if (e.shiftKey) doc.redo();
    else doc.undo();
    return true;
  }
  if (mod && key === 'f' && !e.shiftKey && !e.altKey) {
    editor.findOpen = true;
    return true;
  }
  if (mod && key === 'e' && !e.shiftKey && !e.altKey) {
    editor.exportOpen = true;
    return true;
  }
  if (mod && key === 'y') {
    if (isTyping(e.target)) return false;
    doc.redo();
    return true;
  }
  if (mod && (key === '=' || key === '+')) {
    editor.zoomBy(1.25);
    return true;
  }
  if (mod && key === '-') {
    editor.zoomBy(1 / 1.25);
    return true;
  }
  if (mod && key === '0') {
    editor.fit();
    return true;
  }
  // Enter types into the selected text or balloon, or reframes the selected panel's or frame's image.
  if (key === 'enter' && !mod && !e.altKey && !isTyping(e.target) && editor.view === 'canvas' && actions) {
    if (!editor.crop && actions.editText()) return true;
    const target = editor.crop ? null : actions.selectedImageTarget;
    if (editor.crop) return actions.finishCrop();
    if (target) return actions.startCrop(target);
  }
  // I opens the image editor on the selected image.
  if (
    key === 'i' &&
    !mod &&
    !e.altKey &&
    !e.shiftKey &&
    !isTyping(e.target) &&
    editor.view === 'canvas' &&
    actions
  ) {
    if (actions.editImage()) return true;
  }
  if (layoutShortcut(e, doc, editor)) return true;
  if (actions && elementShortcut(e, editor, actions)) return true;
  if (mod || e.altKey || isTyping(e.target)) return false;

  if (e.shiftKey && (e.code === 'Digit0' || e.code === 'Digit1' || e.code === 'Digit2')) {
    if (e.code === 'Digit0') editor.zoomToPercent(1);
    else if (e.code === 'Digit1') editor.fit();
    else editor.fitToWidth();
    return true;
  }

  if (key === 'n' && editor.view === 'canvas') {
    editor.toggleNodes();
    return true;
  }
  const shape = SHAPE_KINDS.find((k) => k.key.toLowerCase() === key);
  if (shape && editor.view === 'canvas') {
    editor.shapeKind = shape.kind;
    editor.tool = 'shape';
    return true;
  }
  const tool = TOOLS.find((t) => t.key.toLowerCase() === key && !t.comingIn);
  if (tool) {
    editor.tool = tool.id;
    return true;
  }
  return false;
}
