import type { PageChange } from '@core/bridge';
import type { PageId } from '@core/model';
import type { EditorState } from '../stores/editor.svelte';

/** Outlines changes on the canvas for a moment, going to their page unless the person is in the middle of something. */
export function showChanges(
  editor: EditorState,
  changes: PageChange[],
  pageId: PageId,
  follow: boolean,
): void {
  const busy = editor.textEdit || editor.crop || editor.imageEdit || editor.view !== 'canvas';
  if (follow && !busy && pageId !== editor.currentPageId) editor.openPage(pageId);
  editor.agentFlash = { key: Date.now(), changes };
}
