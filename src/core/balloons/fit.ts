import type { BalloonElement, Rect } from '../model';
import { PT_TO_MM, layoutText, type TextMeasurer } from '../text';
import { balloonSizeForText } from './geometry';

/** Slack added around the text so rounding never makes it shrink. */
const SLACK = 0.05;

/**
 * The text block a balloon wraps its text into: about `aspect` times as wide
 * as tall, never narrower than the longest word nor wider than one line.
 */
export function balloonTextBlock(
  e: Pick<BalloonElement, 'text' | 'style' | 'aspect'>,
  measure?: TextMeasurer,
): { width: number; height: number } {
  const style = e.style;
  const size = style.fontSize * PT_TO_MM;
  const lineHeight = size * style.lineHeight;
  const minimum = { width: size * 0.6, height: lineHeight };
  if (!e.text.trim()) return minimum;
  const unbounded = { width: 1e6, height: 1e6 };
  const single = layoutText(e.text, style, { box: unbounded, wrap: false, measure });
  if (style.orientation === 'vertical') {
    // Columns: aim for a block `aspect` wide, measured along the column.
    const column = single.lineHeight;
    const chars = Math.max(1, single.contentHeight / Math.max(size, 1e-6));
    const tall = Math.sqrt((chars * size * column) / Math.max(e.aspect, 0.25));
    const height = Math.max(size, Math.min(single.contentHeight, tall));
    const wrapped = layoutText(e.text, style, { box: { width: 1e6, height }, wrap: true, measure });
    return {
      width: Math.max(minimum.width, wrapped.contentWidth) + SLACK,
      height: Math.max(minimum.height, wrapped.contentHeight) + SLACK,
    };
  }
  const longestWord = Math.max(
    0,
    ...displayWords(e.text, style.allCaps).map(
      (w) => layoutText(w, style, { box: unbounded, wrap: false, measure }).contentWidth,
    ),
  );
  const area = single.contentWidth * single.lineHeight;
  const target = Math.sqrt(area * e.aspect);
  const width = Math.min(single.contentWidth, Math.max(longestWord, target));
  const wrapped = layoutText(e.text, style, { box: { width, height: 1e6 }, wrap: true, measure });
  return {
    width: Math.max(minimum.width, wrapped.contentWidth) + SLACK,
    height: Math.max(minimum.height, wrapped.contentHeight) + SLACK,
  };
}

function displayWords(text: string, allCaps: boolean): string[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (allCaps ? w.toLocaleUpperCase() : w));
}

/** The box an auto-sized balloon takes for its text, keeping its center. */
export function fitBalloonBox(
  e: Pick<
    BalloonElement,
    'text' | 'style' | 'aspect' | 'kind' | 'look' | 'padding' | 'x' | 'y' | 'width' | 'height'
  >,
  measure?: TextMeasurer,
): Rect {
  const block = balloonTextBlock(e, measure);
  const size = balloonSizeForText(e.kind, e.look.depth, e.padding, block);
  const cx = e.x + e.width / 2;
  const cy = e.y + e.height / 2;
  return { x: cx - size.width / 2, y: cy - size.height / 2, width: size.width, height: size.height };
}
