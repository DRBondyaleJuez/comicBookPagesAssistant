import { getContext, setContext } from 'svelte';
import {
  addElements,
  alignElements,
  createGroup,
  dissolveGroup,
  distributeElements,
  duplicateElements,
  moveElements,
  removeElements,
  reorderElements,
  setElementLayer,
  setImageAdjustments,
  updateElement,
  updateImageFill,
} from '@core/commands';
import { imageTargetFill, imageTargetFrame } from '@core/assets';
import { cloneAdjustments } from '@core/imaging';
import { translateElement, type AlignEdge, type DistributeAxis, type DistributeMode } from '@core/geometry';
import {
  cloneElementsWithNewIds,
  flattenElements,
  type Element,
  type ElementId,
  type ImageFill,
  type ImageTarget,
  type Page,
  type ZLayer,
  findElement,
} from '@core/model';
import { toasts } from '../components/toast.svelte';
import type { DocumentState } from '../stores/document.svelte';
import type { EditorState } from '../stores/editor.svelte';

/** Offset of a duplicate or a paste on the same page, in mm. */
export const PASTE_OFFSET = 5;

type ZOrder = 'forward' | 'backward' | 'front' | 'back';

/**
 * Whether resizing keeps proportions: floating images carry their own lock;
 * anything else follows the editor-wide toggle.
 */
export function keepsRatio(elements: readonly Element[], editorLock: boolean): boolean {
  if (elements.length && elements.every((e) => e.type === 'image')) {
    return elements.every((e) => e.type === 'image' && e.lockAspect);
  }
  return editorLock;
}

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

  /** The single selected panel or shape, when it shows an image. */
  get selectedImageTarget(): ImageTarget | null {
    const page = this.page;
    if (!page) return null;
    const panels = this.editor.selectedPanelIds;
    const elements = this.selectedElements;
    let target: ImageTarget | null = null;
    if (panels.length === 1 && !elements.length) target = { kind: 'panel', id: panels[0]! };
    else if (elements.length === 1 && !panels.length && elements[0]!.type === 'shape')
      target = { kind: 'shape', id: elements[0]!.id };
    if (!target) return null;
    return imageTargetFill(this.doc.project, page.id, target)?.type === 'image' ? target : null;
  }

  /** Every selected panel, frame shape or floating image that shows an image. */
  get selectedImageTargets(): ImageTarget[] {
    const page = this.page;
    if (!page) return [];
    const targets: ImageTarget[] = [
      ...this.editor.selectedPanelIds.map((id): ImageTarget => ({ kind: 'panel', id })),
      ...this.selectedElements.flatMap((e): ImageTarget[] =>
        e.type === 'image'
          ? [{ kind: 'image', id: e.id }]
          : e.type === 'shape'
            ? [{ kind: 'shape', id: e.id }]
            : [],
      ),
    ];
    return targets.filter((t) => imageTargetFill(this.doc.project, page.id, t)?.type === 'image');
  }

  /** Starts typing into the single selected text or balloon. */
  editText(): boolean {
    const pageId = this.editor.currentPageId;
    const selected = this.selectedElements;
    const e = selected.length === 1 ? selected[0]! : null;
    if (!pageId || !e || e.locked || (e.type !== 'text' && e.type !== 'balloon')) return false;
    this.editor.textEdit = { pageId, element: e, isNew: false };
    return true;
  }

  /** Opens the image editor on the first selected image. */
  editImage(target = this.selectedImageTargets[0]): boolean {
    const pageId = this.editor.currentPageId;
    if (!pageId || !target) return false;
    this.finishCrop();
    this.editor.imageEdit = { pageId, target };
    return true;
  }

  /** Copies the first selected image's adjustment stack. */
  copyAdjustments(): boolean {
    const page = this.page;
    const target = this.selectedImageTargets[0];
    const fill = page && target ? imageTargetFill(this.doc.project, page.id, target) : null;
    if (fill?.type !== 'image') return false;
    this.editor.adjustmentClipboard = structuredClone(fill.image.adjustments);
    const n = fill.image.adjustments.length;
    toasts.show(n ? `Copied ${n} ${n === 1 ? 'adjustment' : 'adjustments'}` : 'Copied an empty stack');
    return true;
  }

  get canPasteAdjustments() {
    return !!this.editor.adjustmentClipboard && this.selectedImageTargets.length > 0;
  }

  /** Gives every selected image a copy of the copied stack, as one undo step. */
  pasteAdjustments(): boolean {
    const page = this.page;
    const stack = this.editor.adjustmentClipboard;
    const targets = this.selectedImageTargets;
    if (!page || !stack || !targets.length) return false;
    this.doc.transaction(
      targets.length > 1 ? `Paste adjustments to ${targets.length} images` : 'Paste adjustments',
      (tx) => {
        for (const target of targets) {
          tx.run(setImageAdjustments, { pageId: page.id, target, adjustments: cloneAdjustments(stack) });
        }
      },
    );
    return true;
  }

  /** Enters crop mode for a target's image. False if it has none. */
  startCrop(target: ImageTarget): boolean {
    const pageId = this.editor.currentPageId;
    if (!pageId) return false;
    this.finishCrop();
    const fill = imageTargetFill(this.doc.project, pageId, target);
    const frame = imageTargetFrame(this.doc.project, pageId, target);
    if (fill?.type !== 'image' || !frame) return false;
    const image = JSON.parse(JSON.stringify(fill.image)) as ImageFill;
    this.editor.editingShapeId = null;
    this.editor.crop = {
      pageId,
      target,
      targetId: target.kind === 'background' ? 'background' : target.id,
      fill: image,
      original: image,
      frame: frame.frame,
      rotation: frame.rotation,
    };
    return true;
  }

  /** Ends crop mode and keeps the new framing as one undo step. False when not cropping. */
  finishCrop(): boolean {
    const crop = this.editor.crop;
    if (!crop) return false;
    this.editor.crop = null;
    const { offsetX, offsetY, scale, rotation, flipX, flipY } = crop.fill;
    const o = crop.original;
    const changed =
      offsetX !== o.offsetX ||
      offsetY !== o.offsetY ||
      scale !== o.scale ||
      rotation !== o.rotation ||
      flipX !== o.flipX ||
      flipY !== o.flipY;
    if (changed && this.doc.project.pages[crop.pageId]) {
      this.doc.run(updateImageFill, {
        pageId: crop.pageId,
        target: crop.target,
        patch: { offsetX, offsetY, scale, rotation, flipX, flipY },
        label: 'Crop image',
      });
    }
    return true;
  }

  /** Leaves crop mode without keeping the new framing. */
  cancelCrop(): boolean {
    if (!this.editor.crop) return false;
    this.editor.crop = null;
    return true;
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

  /** The elements selectable on the canvas: the open group's children, or the top level. */
  get container(): Element[] {
    const page = this.page;
    if (!page) return [];
    const id = this.editor.isolatedGroupId;
    const group = id ? findElement(page.elements, id)?.element : undefined;
    return group?.type === 'group' ? group.children : page.elements;
  }

  selectAll() {
    this.editor.selectElements(this.container.filter((e) => e.visible && !e.locked).map((e) => e.id));
  }

  get canUngroup() {
    return this.selectedElements.some((e) => e.type === 'group');
  }

  group() {
    const page = this.page;
    const ids = this.selected;
    if (!page || !ids.length) return;
    const result = this.doc.run(createGroup, { pageId: page.id, ids });
    if (result) this.editor.selectElements([result.id]);
  }

  ungroup() {
    const page = this.page;
    const ids = this.selectedElements.filter((e) => e.type === 'group').map((e) => e.id);
    if (!page || !ids.length) return;
    const result = this.doc.run(dissolveGroup, { pageId: page.id, ids });
    if (result) this.editor.selectElements(result.ids);
  }

  /** Opens a group for editing its children on the canvas. */
  enterGroup(id: ElementId) {
    this.editor.isolatedGroupId = id;
    this.editor.selectElements([]);
  }

  /** Leaves the open group (to its parent group, if any) and selects it. */
  exitGroup() {
    const page = this.page;
    const id = this.editor.isolatedGroupId;
    if (!page || !id) return;
    this.editor.isolatedGroupId = findElement(page.elements, id)?.group?.id ?? null;
    this.editor.selectElements([id]);
  }

  align(edge: AlignEdge) {
    const page = this.page;
    const ids = this.editable;
    if (!page || !ids.length) return;
    const to = this.editor.alignTo;
    if (to === 'key') {
      const keyId = this.selected.find((id) => id === this.editor.selectedElementIds[0]);
      const rest = ids.filter((id) => id !== keyId);
      if (keyId && rest.length) this.doc.run(alignElements, { pageId: page.id, ids: rest, edge, to, keyId });
      return;
    }
    this.doc.run(alignElements, { pageId: page.id, ids, edge, to });
  }

  distribute(axis: DistributeAxis, mode: DistributeMode) {
    const page = this.page;
    const ids = this.editable;
    if (!page || ids.length < 2) return;
    const to = this.editor.alignTo === 'key' ? 'selection' : this.editor.alignTo;
    this.doc.run(distributeElements, { pageId: page.id, ids, axis, mode, to });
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
