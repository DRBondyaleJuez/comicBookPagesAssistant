import { getContext, setContext } from 'svelte';
import {
  addElements,
  duplicateElements,
  moveElements,
  removeElements,
  reorderElements,
  setElementLayer,
  updateElement,
} from '@core/commands';
import { translateElement } from '@core/geometry';
import {
  cloneElementsWithNewIds,
  flattenElements,
  type Element,
  type ElementId,
  type Page,
  type ZLayer,
} from '@core/model';
import type { DocumentState } from '../stores/document.svelte';
import type { EditorState } from '../stores/editor.svelte';

/** Offset of a duplicate or a paste on the same page, in mm. */
export const PASTE_OFFSET = 5;

type ZOrder = 'forward' | 'backward' | 'front' | 'back';

/**
 * Editing actions on the selected elements, shared by keyboard shortcuts,
 * the canvas context menu and the layers panel.
 */
export class ElementActions {
  constructor(
    private readonly doc: DocumentState,
    private readonly editor: EditorState,
  ) {}

  get page(): Page | undefined {
    const id = this.editor.currentPageId;
    return id ? this.doc.project.pages[id] : undefined;
  }

  /** Selected elements that still exist on the current page (any depth), in stacking order. */
  get selectedElements(): Element[] {
    const page = this.page;
    if (!page) return [];
    const set = new Set(this.editor.selectedElementIds);
    return flattenElements(page.elements).filter((e) => set.has(e.id));
  }

  get selected(): ElementId[] {
    return this.selectedElements.map((e) => e.id);
  }

  /** Selected elements that are not locked. */
  get editable(): ElementId[] {
    return this.selectedElements.filter((e) => !e.locked).map((e) => e.id);
  }

  get hasSelection() {
    return this.selected.length > 0;
  }

  get canPaste() {
    return !!this.editor.clipboard && !!this.page;
  }

  selectAll() {
    const page = this.page;
    if (page)
      this.editor.selectElements(page.elements.filter((e) => e.visible && !e.locked).map((e) => e.id));
  }

  clear() {
    this.editor.selectElements([]);
  }

  delete() {
    const page = this.page;
    const ids = this.editable;
    if (!page || !ids.length) return;
    this.doc.run(removeElements, { pageId: page.id, ids });
  }

  /** Arrow-key nudge; repeated nudges merge into one undo step. */
  nudge(dx: number, dy: number) {
    const page = this.page;
    const ids = this.editable;
    if (!page || !ids.length) return;
    this.doc.run(moveElements, { pageId: page.id, ids, dx, dy, merge: `nudge:${ids.join(',')}` });
  }

  copy(): boolean {
    const page = this.page;
    const elements = this.selectedElements;
    if (!page || !elements.length) return false;
    this.editor.clipboard = {
      elements: structuredClone(elements) as Element[],
      sourcePageId: page.id,
      pastes: 0,
    };
    return true;
  }

  cut() {
    if (this.copy()) {
      const page = this.page!;
      const ids = this.selected;
      this.doc.run(removeElements, { pageId: page.id, ids });
    }
  }

  /** Pastes on top of the current page: offset on the source page, in place on another page. */
  paste() {
    const page = this.page;
    const clip = this.editor.clipboard;
    if (!page || !clip) return;
    const onPage = new Set(flattenElements(page.elements).map((e) => e.id));
    const samePage = clip.sourcePageId === page.id && clip.elements.some((e) => onPage.has(e.id));
    const pastes = clip.sourcePageId === page.id ? clip.pastes + 1 : 0;
    const shift = samePage ? PASTE_OFFSET * pastes : 0;
    const copies = cloneElementsWithNewIds(clip.elements);
    if (shift) for (const e of copies) translateElement(e, shift, shift);
    const result = this.doc.run(addElements, { pageId: page.id, elements: copies });
    if (!result) return;
    if (clip.sourcePageId === page.id) this.editor.clipboard = { ...clip, pastes };
    this.editor.selectElements(result.ids);
  }

  duplicate() {
    const page = this.page;
    const ids = this.selected;
    if (!page || !ids.length) return;
    const result = this.doc.run(duplicateElements, {
      pageId: page.id,
      ids,
      offset: { x: PASTE_OFFSET, y: PASTE_OFFSET },
    });
    if (result) this.editor.selectElements(result.ids);
  }

  reorder(to: ZOrder) {
    const page = this.page;
    const ids = this.selected;
    if (page && ids.length) this.doc.run(reorderElements, { pageId: page.id, ids, to });
  }

  setLayer(zLayer: ZLayer) {
    const page = this.page;
    const ids = this.selected;
    if (page && ids.length) this.doc.run(setElementLayer, { pageId: page.id, ids, zLayer });
  }

  /** Locks the selection, or unlocks it when everything is locked. */
  toggleLock() {
    const page = this.page;
    const ids = this.selected;
    if (!page || !ids.length) return;
    const allLocked = this.selectedElements.every((e) => e.locked);
    this.doc.run(updateElement, { pageId: page.id, ids, patch: { locked: !allLocked } });
  }

  /** Sets visibility or locking of specific elements (layers panel toggles). */
  setFlag(ids: ElementId[], patch: { visible?: boolean; locked?: boolean }) {
    const page = this.page;
    if (page && ids.length) this.doc.run(updateElement, { pageId: page.id, ids, patch });
  }

  rename(id: ElementId, name: string) {
    const page = this.page;
    if (page) this.doc.run(updateElement, { pageId: page.id, ids: [id], patch: { name: name.trim() } });
  }

  hide() {
    const page = this.page;
    const ids = this.selected;
    if (!page || !ids.length) return;
    this.doc.run(updateElement, { pageId: page.id, ids, patch: { visible: false } });
    this.clear();
  }
}

const KEY = Symbol('element-actions');

export function setElementActionsContext(actions: ElementActions): ElementActions {
  return setContext(KEY, actions);
}

export function getElementActionsContext(): ElementActions {
  const actions = getContext<ElementActions | undefined>(KEY);
  if (!actions) throw new Error('getElementActionsContext() called outside an editor');
  return actions;
}
