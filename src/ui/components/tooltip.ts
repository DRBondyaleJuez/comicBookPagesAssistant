import type { Action } from 'svelte/action';
import { tx } from '@ui/i18n';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';
export interface TooltipOptions {
  text: string;
  shortcut?: string;
  placement?: TooltipPlacement;
}
export type TooltipParam = TooltipOptions | string | undefined;

const SHOW_DELAY_MS = 400;
const GAP = 8;

let bubble: HTMLDivElement | null = null;

function getBubble(): HTMLDivElement {
  if (bubble && document.body.contains(bubble)) return bubble;
  bubble = document.createElement('div');
  bubble.className = 'cbpm-tooltip';
  bubble.setAttribute('role', 'tooltip');
  bubble.id = 'cbpm-tooltip';
  document.body.appendChild(bubble);
  return bubble;
}

function normalize(param: TooltipParam): TooltipOptions | null {
  if (!param) return null;
  return typeof param === 'string' ? { text: param } : param;
}

function position(anchor: HTMLElement, el: HTMLElement, placement: TooltipPlacement) {
  const a = anchor.getBoundingClientRect();
  const b = el.getBoundingClientRect();
  let x = a.left + a.width / 2 - b.width / 2;
  let y = a.bottom + GAP;
  if (placement === 'top') y = a.top - b.height - GAP;
  if (placement === 'left' || placement === 'right') {
    y = a.top + a.height / 2 - b.height / 2;
    x = placement === 'left' ? a.left - b.width - GAP : a.right + GAP;
  }
  // Flip vertically if it would leave the viewport, then clamp horizontally.
  if (y + b.height > window.innerHeight - 4) y = a.top - b.height - GAP;
  if (y < 4) y = a.bottom + GAP;
  x = Math.max(4, Math.min(x, window.innerWidth - b.width - 4));
  el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

/**
 * Shows a small floating label on hover/focus. One shared bubble lives on <body>,
 * so tooltips are never clipped by scroll containers.
 */
export const tooltip: Action<HTMLElement, TooltipParam> = (node, param) => {
  let opts = normalize(param);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let visible = false;

  const show = () => {
    if (!opts) return;
    const el = getBubble();
    el.replaceChildren(document.createTextNode(tx(opts.text)));
    if (opts.shortcut) {
      const k = document.createElement('kbd');
      k.textContent = opts.shortcut;
      el.appendChild(k);
    }
    el.dataset.visible = 'true';
    node.setAttribute('aria-describedby', el.id);
    position(node, el, opts.placement ?? 'bottom');
    visible = true;
  };

  const hide = () => {
    clearTimeout(timer);
    if (!visible) return;
    visible = false;
    node.removeAttribute('aria-describedby');
    if (bubble) bubble.dataset.visible = 'false';
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(show, SHOW_DELAY_MS);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') hide();
  };

  node.addEventListener('pointerenter', schedule);
  node.addEventListener('pointerleave', hide);
  node.addEventListener('pointerdown', hide);
  node.addEventListener('focusin', show);
  node.addEventListener('focusout', hide);
  node.addEventListener('keydown', onKey);

  return {
    update(p) {
      opts = normalize(p);
      if (visible) show();
    },
    destroy() {
      hide();
      node.removeEventListener('pointerenter', schedule);
      node.removeEventListener('pointerleave', hide);
      node.removeEventListener('pointerdown', hide);
      node.removeEventListener('focusin', show);
      node.removeEventListener('focusout', hide);
      node.removeEventListener('keydown', onKey);
    },
  };
};
