<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import AlignCenter from '@lucide/svelte/icons/align-center';
  import AlignJustify from '@lucide/svelte/icons/align-justify';
  import AlignLeft from '@lucide/svelte/icons/align-left';
  import AlignRight from '@lucide/svelte/icons/align-right';
  import AlignVerticalJustifyCenter from '@lucide/svelte/icons/align-vertical-justify-center';
  import AlignVerticalJustifyEnd from '@lucide/svelte/icons/align-vertical-justify-end';
  import AlignVerticalJustifyStart from '@lucide/svelte/icons/align-vertical-justify-start';
  import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Unlink from '@lucide/svelte/icons/unlink';
  import Zap from '@lucide/svelte/icons/zap';
  import type { LucideIcon } from '@lucide/svelte';
  import {
    addTextStyle,
    convertTextToSfx,
    removeTextStyle,
    updateText,
    updateTextStyle,
    type TextStylePatch,
  } from '@core/commands';
  import { nearestWeight, projectFontFamilies, weightName } from '@core/text';
  import {
    fromMm,
    newId,
    toMm,
    cloneTextStyle,
    type AutoFit,
    type BalloonElement,
    type TextElement,
    type TextStyle,
    type TextStyleId,
  } from '@core/model';
  import { Button, ColorPicker, IconButton, NumberField, Panel, Select, Slider, Toggle } from '../components';
  import { getDocumentContext } from '../stores/document.svelte';
  import { getEditorContext } from '../stores/editor.svelte';
  import { getElementActionsContext } from '../editor/elementActions';
  import FillPicker from '../fill/FillPicker.svelte';
  import FontPicker from './FontPicker.svelte';
  import FontManager from './FontManager.svelte';

  let { elements }: { elements: (TextElement | BalloonElement)[] } = $props();

  const doc = getDocumentContext();
  const editor = getEditorContext();
  const actions = getElementActionsContext();

  const first = $derived(elements[0]!);
  const style = $derived(first.style);
  const ids = $derived(elements.map((e) => e.id));
  const key = $derived(ids.join());
  const pageId = $derived(editor.currentPageId);
  const texts = $derived(elements.filter((e): e is TextElement => e.type === 'text'));
  const settings = $derived(doc.project.settings);
  const unit = $derived(settings.unit);
  const precision = $derived(unit === 'px' ? 0 : unit === 'in' ? 3 : 2);
  const show = (mm: number) => fromMm(mm, unit, settings.dpi);
  const mm = (v: number) => Math.round(toMm(v, unit, settings.dpi) * 1000) / 1000;

  let fontsOpen = $state(false);

  function patchStyle(style: TextStylePatch, merge?: string) {
    if (pageId) doc.run(updateText, { pageId, ids, patch: { style }, merge: merge && `${merge}-${key}` });
  }

  // Font and weight
  const family = $derived(projectFontFamilies(doc.project).find((f) => f.family === style.fontFamily));
  const weights = $derived(family?.weights ?? [100, 200, 300, 400, 500, 600, 700, 800, 900]);
  const weightOptions = $derived(
    weights.map((w) => ({ value: String(w), label: tx(`${weightName(w)}||weight`) })),
  );
  function setFamily(fontFamily: string) {
    const f = projectFontFamilies(doc.project).find((x) => x.family === fontFamily);
    const fontWeight = f ? nearestWeight(f.weights, style.fontWeight) : style.fontWeight;
    patchStyle({ fontFamily, fontWeight, ...(f && !f.italic && { italic: false }) });
  }

  const ALIGNS: { value: TextStyle['align']; label: string; icon: LucideIcon }[] = [
    { value: 'left', label: 'Align left', icon: AlignLeft },
    { value: 'center', label: 'Align center', icon: AlignCenter },
    { value: 'right', label: 'Align right', icon: AlignRight },
    { value: 'justify', label: 'Justify', icon: AlignJustify },
  ];
  const VALIGNS: { value: TextStyle['verticalAlign']; label: string; icon: LucideIcon }[] = [
    { value: 'top', label: 'Top', icon: AlignVerticalJustifyStart },
    { value: 'middle', label: 'Middle', icon: AlignVerticalJustifyCenter },
    { value: 'bottom', label: 'Bottom', icon: AlignVerticalJustifyEnd },
  ];
  const AUTOFIT: { value: AutoFit; label: string }[] = [
    { value: 'autoWidth', label: 'Auto width' },
    { value: 'growBox', label: 'Grow height to fit' },
    { value: 'shrinkText', label: 'Shrink text to fit' },
    { value: 'none', label: 'Fixed box' },
  ];
  function setAutoFit(autoFit: AutoFit) {
    if (pageId) doc.run(updateText, { pageId, ids: texts.map((t) => t.id), patch: { autoFit } });
  }

  const DEFAULT_SHADOW = { color: '#17161c', opacity: 0.6, blur: 0.6, offsetX: 0.5, offsetY: 0.5 };

  // Text styles
  const styles = $derived(doc.project.textStyles);
  const linkedId = $derived(elements.every((e) => e.styleId === first.styleId) ? (first.styleId ?? '') : '');
  const linked = $derived(styles.find((s) => s.id === linkedId));
  const styleOptions = $derived([
    { value: '', label: linkedId || !first.styleId ? 'No style (custom)' : 'Mixed' },
    ...styles.map((s) => ({ value: s.id, label: s.name, raw: true })),
  ]);
  function applyStyle(id: string) {
    if (!pageId) return;
    if (!id) doc.run(updateText, { pageId, ids, patch: { styleId: null } });
    else doc.run(updateText, { pageId, ids, patch: { styleId: id as TextStyleId } });
  }

  let naming = $state<'new' | 'rename' | null>(null);
  let nameDraft = $state('');
  function startNaming(kind: 'new' | 'rename') {
    naming = kind;
    nameDraft = kind === 'rename' && linked ? linked.name : '';
  }
  function submitName() {
    const name = nameDraft.trim();
    if (!name || !pageId) return;
    if (naming === 'new') {
      doc.run(addTextStyle, {
        style: { id: newId('textStyle'), name, style: cloneTextStyle(style) },
        link: { pageId, ids },
      });
    } else if (naming === 'rename' && linked) {
      doc.run(updateTextStyle, { id: linked.id, name });
    }
    naming = null;
  }
  /** Saves this text's look into its style; every linked text follows. */
  function redefineStyle() {
    if (!linked) return;
    doc.run(updateTextStyle, { id: linked.id, style: cloneTextStyle(style) });
  }
  const differs = $derived(!!linked && JSON.stringify(linked.style) !== JSON.stringify(style));
</script>

<Panel title={elements.length > 1 ? tr('Text ({0})', elements.length) : tr('Text')}>
  <div class="stack">
    <div class="style-row">
      <div class="grow">
        <Select label={tr('Text style')} value={linkedId} options={styleOptions} onchange={applyStyle} />
      </div>
      <IconButton
        icon={BookmarkPlus}
        size="sm"
        label={tr('Save as new style')}
        onclick={() => startNaming('new')}
      />
      {#if linked}
        <IconButton
          icon={Pencil}
          size="sm"
          label={tr('Rename style "{0}"', linked.name)}
          onclick={() => startNaming('rename')}
        />
        <IconButton
          icon={Trash2}
          size="sm"
          label={tr('Delete style "{0}"', linked.name)}
          onclick={() => doc.run(removeTextStyle, { id: linked!.id })}
        />
      {/if}
    </div>
    {#if naming}
      <form
        class="name-form"
        onsubmit={(e) => {
          e.preventDefault();
          submitName();
        }}
      >
        <label class="visually-hidden" for="text-style-name">{tr('Style name')}</label>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          id="text-style-name"
          bind:value={nameDraft}
          maxlength="80"
          placeholder={naming === 'new' ? tr('Style name, e.g. Whisper') : tr('New name')}
          autofocus
          onkeydown={(e) => e.key === 'Escape' && (naming = null)}
        />
        <Button size="sm" variant="primary" type="submit" disabled={!nameDraft.trim()}>
          {naming === 'new' ? tr('Save') : tr('Rename')}
        </Button>
      </form>
    {/if}
    {#if linked && differs}
      <div class="linked-note">
        <Button size="sm" icon={RefreshCw} onclick={redefineStyle}>{tr('Update "{0}"', linked.name)}</Button>
        <Button size="sm" variant="ghost" icon={Unlink} onclick={() => applyStyle('')}>{tr('Detach')}</Button>
      </div>
    {:else if linked}
      <p class="hint">{tr('Linked: editing "{0}" updates all text that uses it.', linked.name)}</p>
    {/if}

    <FontPicker value={style.fontFamily} onchange={setFamily} onmanage={() => (fontsOpen = true)} />
    <div class="row">
      <NumberField
        label={tr('Size')}
        unit="pt"
        min={1}
        max={500}
        step={0.5}
        precision={1}
        value={style.fontSize}
        onchange={(fontSize) => patchStyle({ fontSize })}
      />
      <Select
        label={tr('Weight')}
        value={String(nearestWeight(weights, style.fontWeight))}
        options={weightOptions}
        onchange={(w) => patchStyle({ fontWeight: Number(w) })}
      />
    </div>
    <div class="row">
      <Toggle label={tr('Italic')} checked={style.italic} onchange={(italic) => patchStyle({ italic })} />
      <Toggle
        label={tr('All caps')}
        checked={style.allCaps}
        onchange={(allCaps) => patchStyle({ allCaps })}
      />
    </div>
    <ColorPicker
      label={tr('Color')}
      value={style.color}
      onchange={(color) => patchStyle({ color }, 'color')}
    />

    <div class="buttons" role="group" aria-label={tr('Alignment')}>
      {#each ALIGNS as a (a.value)}
        <IconButton
          icon={a.icon}
          size="sm"
          label={a.label}
          active={style.align === a.value}
          onclick={() => patchStyle({ align: a.value })}
        />
      {/each}
      <span class="sep"></span>
      {#each VALIGNS as a (a.value)}
        <IconButton
          icon={a.icon}
          size="sm"
          label={tr('Vertical align: {0}', tx(a.label).toLowerCase())}
          active={style.verticalAlign === a.value}
          onclick={() => patchStyle({ verticalAlign: a.value })}
        />
      {/each}
    </div>

    <Slider
      label={tr('Line height')}
      min={0.6}
      max={3}
      step={0.05}
      precision={2}
      defaultValue={1.15}
      value={style.lineHeight}
      oninput={(lineHeight) => patchStyle({ lineHeight }, 'line')}
      onchange={(lineHeight) => patchStyle({ lineHeight }, 'line')}
    />
    <Slider
      label={tr('Letter spacing')}
      min={-20}
      max={100}
      step={1}
      unit="%"
      defaultValue={0}
      value={Math.round(style.letterSpacing * 100)}
      oninput={(v) => patchStyle({ letterSpacing: v / 100 }, 'spacing')}
      onchange={(v) => patchStyle({ letterSpacing: v / 100 }, 'spacing')}
    />
    <Select
      label={tr('Direction')}
      value={style.orientation}
      options={[
        { value: 'horizontal', label: tr('Horizontal') },
        { value: 'vertical', label: tr('Vertical (top to bottom, manga)') },
      ]}
      onchange={(orientation) => patchStyle({ orientation })}
    />
    {#if texts.length === elements.length}
      <Select label={tr('Box')} value={texts[0]!.autoFit} options={AUTOFIT} onchange={setAutoFit} />
      <Button
        size="sm"
        icon={Zap}
        onclick={() => pageId && doc.run(convertTextToSfx, { pageId, ids: texts.map((t) => t.id) })}
      >
        {tr('Convert to SFX lettering')}
      </Button>
      {#if pageId}
        <FillPicker
          {pageId}
          targets={texts.map((t) => ({ kind: 'element' as const, id: t.id }))}
          fill={texts[0]!.fill}
          colorLabel={tr('Box color')}
        />
      {/if}
    {/if}

    <div class="row">
      <NumberField
        label={tr('Outline')}
        {unit}
        min={0}
        step={unit === 'px' ? 1 : 0.1}
        {precision}
        value={show(style.outline.width)}
        onchange={(v) => patchStyle({ outline: { width: Math.max(0, mm(v)) } })}
      />
      <ColorPicker
        label={tr('Outline color')}
        value={style.outline.color}
        onchange={(color) => patchStyle({ outline: { color } }, 'outline-color')}
      />
    </div>

    <Toggle
      label={tr('Shadow')}
      checked={!!style.shadow}
      onchange={(on) => patchStyle({ shadow: on ? DEFAULT_SHADOW : null })}
    />
    {#if style.shadow}
      <ColorPicker
        label={tr('Shadow color')}
        value={style.shadow.color}
        onchange={(color) => patchStyle({ shadow: { color } }, 'shadow-color')}
      />
      <Slider
        label={tr('Shadow opacity')}
        min={0}
        max={100}
        unit="%"
        value={Math.round(style.shadow.opacity * 100)}
        oninput={(v) => patchStyle({ shadow: { opacity: v / 100 } }, 'shadow-opacity')}
        onchange={(v) => patchStyle({ shadow: { opacity: v / 100 } }, 'shadow-opacity')}
      />
      <div class="row">
        <NumberField
          label={tr('Offset X')}
          {unit}
          step={unit === 'px' ? 1 : 0.1}
          {precision}
          value={show(style.shadow.offsetX)}
          onchange={(v) => patchStyle({ shadow: { offsetX: mm(v) } })}
        />
        <NumberField
          label={tr('Offset Y')}
          {unit}
          step={unit === 'px' ? 1 : 0.1}
          {precision}
          value={show(style.shadow.offsetY)}
          onchange={(v) => patchStyle({ shadow: { offsetY: mm(v) } })}
        />
      </div>
      <NumberField
        label={tr('Blur')}
        {unit}
        min={0}
        step={unit === 'px' ? 1 : 0.1}
        {precision}
        value={show(style.shadow.blur)}
        onchange={(v) => patchStyle({ shadow: { blur: Math.max(0, mm(v)) } })}
      />
    {/if}

    {#if elements.length === 1}
      <Button size="sm" variant="ghost" icon={Pencil} onclick={() => actions.editText()}>
        {tr('Edit text (Enter)')}
      </Button>
    {/if}
  </div>
</Panel>

<FontManager bind:open={fontsOpen} />

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  .row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
    align-items: end;
  }
  .style-row {
    display: flex;
    align-items: flex-end;
    gap: var(--space-1);
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .name-form {
    display: flex;
    gap: var(--space-3);
  }
  .name-form input {
    flex: 1;
    min-width: 0;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
  }
  .name-form input:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -1px;
  }
  .linked-note {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .hint {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .buttons {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .sep {
    width: 1px;
    height: 18px;
    margin: 0 var(--space-2);
    background: var(--color-border);
  }
</style>
