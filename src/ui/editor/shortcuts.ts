import type { DocumentState } from '../stores/document.svelte';
import type { EditorState } from '../stores/editor.svelte';
import { TOOLS } from './tools';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest('input, textarea, select, [contenteditable="true"]');
}

/** Global editor shortcuts. Returns true when the event was handled. */
export function handleShortcut(e: KeyboardEvent, doc: DocumentState, editor: EditorState): boolean {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();

  if (mod && key === 'z') {
    // Let text fields keep their own undo while typing.
    if (isTyping(e.target)) return false;
    if (e.shiftKey) doc.redo();
    else doc.undo();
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
  if (mod || e.altKey || isTyping(e.target)) return false;

  if (e.shiftKey && (e.code === 'Digit0' || e.code === 'Digit1' || e.code === 'Digit2')) {
    if (e.code === 'Digit0') editor.zoomToPercent(1);
    else if (e.code === 'Digit1') editor.fit();
    else editor.fitToWidth();
    return true;
  }

  const tool = TOOLS.find((t) => t.key.toLowerCase() === key && !t.comingIn);
  if (tool) {
    editor.tool = tool.id;
    return true;
  }
  return false;
}
