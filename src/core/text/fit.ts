import type { Element, TextElement } from '../model';
import { fitText } from './layout';

/**
 * Resizes a text element's box to its text according to its auto-fit mode.
 * Auto-width text keeps the edge its alignment points to (left, center or
 * right); vertical text keeps its right edge, where its first column is.
 */
export function refitTextElement(e: TextElement): void {
  if (e.autoFit !== 'autoWidth' && e.autoFit !== 'growBox') return;
  const fit = fitText(e.text, e.style, { width: e.width, height: e.height }, e.autoFit);
  const vertical = e.style.orientation === 'vertical';
  if (fit.width !== e.width) {
    const anchor = vertical
      ? 1
      : e.style.align === 'center' || e.style.align === 'justify'
        ? 0.5
        : e.style.align === 'right'
          ? 1
          : 0;
    if (e.autoFit === 'autoWidth' || vertical) e.x += (e.width - fit.width) * anchor;
    e.width = fit.width;
  }
  e.height = fit.height;
}

/** Refits every auto-sized text in a list of elements, groups included. */
export function refitTexts(elements: Element[], only?: (e: Element) => boolean): void {
  for (const e of elements) {
    if (e.type === 'group') refitTexts(e.children, only);
    else if (e.type === 'text' && (!only || only(e))) refitTextElement(e);
  }
}
