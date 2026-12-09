import { addFx, updatePanels, updateShapes } from '@core/commands';
import type { FxPreset, FxPresetGroup } from '@core/fx';
import type { Fill, PanelId, Tone } from '@core/model';
import { toasts } from '../components/toast.svelte';
import type { DocumentState } from '../stores/document.svelte';
import type { EditorState } from '../stores/editor.svelte';

/** What a preset will change with the current selection, for the gallery's hint. */
export function fxTarget(group: FxPresetGroup, doc: DocumentState, editor: EditorState): string {
  const panels = editor.selectedPanelIds.length;
  const shapes = selectedShapeIds(doc, editor).length;
  if (group === 'focus' || group === 'speed')
    return panels === 1 ? 'Lines go in the selected panel' : 'Lines cover the page';
  if (group === 'texture')
    return panels === 1 ? 'The texture covers the selected panel' : 'The texture covers the page';
  if (group === 'tone') {
    if (panels) return `Tones fill ${panels === 1 ? 'the selected panel' : `${panels} selected panels`}`;
    if (shapes) return `Tones fill ${shapes === 1 ? 'the selected shape' : `${shapes} selected shapes`}`;
    return 'Select panels or shapes to fill them with a tone';
  }
  if (panels) return `Shadows go under ${panels === 1 ? 'the selected panel' : `${panels} selected panels`}`;
  return 'Shadows go under every panel of the page';
}

function selectedShapeIds(doc: DocumentState, editor: EditorState) {
  const page = editor.currentPageId ? doc.project.pages[editor.currentPageId] : undefined;
  return (page?.elements ?? [])
    .filter((e) => e.type === 'shape' && editor.selectedElementIds.includes(e.id))
    .map((e) => e.id);
}

/** A tone over what the fill was: a solid color becomes the paper behind the screen. */
function toneFill(tone: Tone, current: Fill): Fill {
  return {
    type: 'tone',
    tone: { ...tone, background: current.type === 'color' ? current.color : tone.background },
  };
}

/** Applies a gallery preset to the current page and selection. */
export function applyFxPreset(preset: FxPreset, doc: DocumentState, editor: EditorState) {
  const pageId = editor.currentPageId;
  const page = pageId ? doc.project.pages[pageId] : undefined;
  if (!pageId || !page) return;
  const panelIds = editor.selectedPanelIds.filter((id) => page.layout.panels.some((p) => p.id === id));
  if (preset.type === 'element') {
    const panelId: PanelId | null = panelIds.length === 1 ? panelIds[0]! : null;
    const result = doc.run(addFx, {
      pageId,
      effect: structuredClone(preset.effect),
      panelId,
      ...(preset.color ? { color: preset.color } : {}),
      ...(preset.blendMode ? { blendMode: preset.blendMode } : {}),
      ...(preset.opacity !== undefined ? { opacity: preset.opacity } : {}),
    });
    if (result) editor.selectElements([result.id]);
    return;
  }
  if (preset.type === 'tone') {
    const shapeIds = selectedShapeIds(doc, editor);
    if (panelIds.length) {
      doc.transaction(`Apply ${preset.name} tone`, (tx) => {
        for (const id of panelIds) {
          const panel = page.layout.panels.find((p) => p.id === id)!;
          tx.run(updatePanels, {
            pageId,
            panelIds: [id],
            patch: { fill: toneFill(preset.tone, panel.fill) },
          });
        }
      });
    } else if (shapeIds.length) {
      doc.transaction(`Apply ${preset.name} tone`, (tx) => {
        for (const id of shapeIds) {
          const shape = page.elements.find((e) => e.id === id);
          if (shape?.type !== 'shape') continue;
          tx.run(updateShapes, { pageId, ids: [id], patch: { fill: toneFill(preset.tone, shape.fill) } });
        }
      });
    } else {
      toasts.show('Select panels or shapes to fill them with a screentone.');
    }
    return;
  }
  const targets = panelIds.length ? panelIds : page.layout.panels.map((p) => p.id);
  if (targets.length)
    doc.run(updatePanels, { pageId, panelIds: targets, patch: { shadow: { ...preset.shadow } } });
}
