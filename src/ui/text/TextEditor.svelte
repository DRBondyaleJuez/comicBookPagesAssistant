<script lang="ts">
  import { tr } from '@ui/i18n';
  import { onMount } from 'svelte';
  import { worldToScreen, type View } from '@canvas/viewport';
  import { fontStack, PT_TO_MM, shrinkScale } from '@core/text';
  import type { AutoFit, BalloonElement, TextElement } from '@core/model';
  import { balloonTextArea } from '@core/balloons';

  interface Props {
    element: TextElement | BalloonElement;
    view: View;
    /** Where the canvas starts inside the overlay's positioning parent (px). */
    origin: { x: number; y: number };
    /** Called once when typing ends: the new text, or null to keep the old one. */
    onfinish: (text: string | null) => void;
    /** Called as the text changes (balloons grow around it while you type). */
    oninput?: (text: string) => void;
  }

  let { element, view, origin, onfinish, oninput }: Props = $props();

  let el: HTMLDivElement | undefined = $state();
  let done = false;

  // The box the text flows in: a balloon's text area, or the text box.
  const box = $derived.by(() => {
    const area = element.type === 'balloon' ? balloonTextArea(element) : element;
    return {
      x: area.x,
      y: area.y,
      width: Math.max(1, area.width),
      height: Math.max(1, area.height),
    };
  });
  const autoFit = $derived<AutoFit>(element.type === 'text' ? element.autoFit : 'shrinkText');
  const style = $derived(element.style);
  const vertical = $derived(style.orientation === 'vertical');
  // Shrunk text is edited at the size it is shown (fixed when editing starts).
  const scale = $derived(
    autoFit === 'shrinkText' && !(element.type === 'balloon' && element.autoSize)
      ? shrinkScale(element.text, style, box)
      : 1,
  );
  const center = $derived(worldToScreen(view, { x: box.x + box.width / 2, y: box.y + box.height / 2 }));
  const px = (mm: number) => mm * view.zoom;
  const sized = $derived(autoFit !== 'autoWidth');

  const css = $derived(
    [
      `left:${origin.x + center.x}px`,
      `top:${origin.y + center.y}px`,
      `transform:translate(-50%,-50%) rotate(${element.rotation}deg)`,
      sized && !vertical ? `width:${px(box.width)}px` : '',
      sized && vertical ? `height:${px(box.height)}px` : '',
      sized && autoFit !== 'growBox' ? `min-height:${px(box.height)}px` : '',
      sized && autoFit !== 'growBox' && !vertical ? `height:${px(box.height)}px` : '',
      `justify-content:${style.verticalAlign === 'top' ? 'flex-start' : style.verticalAlign === 'bottom' ? 'flex-end' : 'center'}`,
    ]
      .filter(Boolean)
      .join(';'),
  );
  const textCss = $derived(
    [
      `font-family:${fontStack(style.fontFamily)}`,
      `font-size:${px(style.fontSize * PT_TO_MM * scale)}px`,
      `font-weight:${style.fontWeight}`,
      `font-style:${style.italic ? 'italic' : 'normal'}`,
      `line-height:${style.lineHeight}`,
      `letter-spacing:${style.letterSpacing}em`,
      `text-align:${style.align}`,
      `text-transform:${style.allCaps ? 'uppercase' : 'none'}`,
      `color:${style.color}`,
      style.outline.width > 0
        ? `-webkit-text-stroke:${px(style.outline.width * 2 * scale)}px ${style.outline.color};paint-order:stroke fill`
        : '',
      style.shadow
        ? `text-shadow:${px(style.shadow.offsetX)}px ${px(style.shadow.offsetY)}px ${px(style.shadow.blur)}px ${style.shadow.color}`
        : '',
      vertical ? 'writing-mode:vertical-rl;text-orientation:upright' : '',
      sized ? 'white-space:pre-wrap;overflow-wrap:anywhere' : 'white-space:pre',
    ]
      .filter(Boolean)
      .join(';'),
  );

  onMount(() => {
    if (!el) return;
    // The browser owns the content while typing; Svelte only seeds it.
    // eslint-disable-next-line svelte/no-dom-manipulating
    el.textContent = element.text;
    el.focus();
    // Select everything so typing replaces it; new text starts empty anyway.
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  });

  /** The typed text, without the all-caps display (innerText applies text-transform). */
  function currentText(): string {
    if (!el) return '';
    const transform = el.style.textTransform;
    el.style.textTransform = 'none';
    // innerText turns line breaks into \n (contenteditable may add a trailing one).
    const text = el.innerText.replace(/\n$/, '');
    el.style.textTransform = transform;
    return text;
  }

  function finish(keep: boolean) {
    if (done) return;
    done = true;
    if (!keep || !el) {
      onfinish(null);
      return;
    }
    onfinish(currentText());
  }

  function onkeydown(e: KeyboardEvent) {
    // Keys typed here never reach the canvas shortcuts.
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      finish(true);
    }
  }

  function onpaste(e: ClipboardEvent) {
    // Paste as plain text.
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') ?? '';
    document.execCommand('insertText', false, text);
  }
</script>

<div class="text-editor" style={css}>
  <div
    bind:this={el}
    class="content"
    style={textCss}
    contenteditable="plaintext-only"
    role="textbox"
    tabindex="0"
    aria-multiline="true"
    aria-label={element.type === 'balloon' ? tr('Balloon text') : tr('Text')}
    spellcheck="true"
    {onkeydown}
    {onpaste}
    oninput={() => oninput?.(currentText())}
    onblur={() => finish(true)}
    onpointerdown={(e) => e.stopPropagation()}
  ></div>
</div>

<style>
  .text-editor {
    position: absolute;
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-width: 4px;
    outline: 1px dashed var(--color-selection);
    outline-offset: 2px;
    pointer-events: auto;
  }
  .content {
    min-width: 2px;
    outline: none;
    caret-color: var(--color-selection);
    cursor: text;
  }
</style>
