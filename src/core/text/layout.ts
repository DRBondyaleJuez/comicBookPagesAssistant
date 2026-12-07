import type { AutoFit, TextStyle } from '../model';
import { PT_TO_MM, getTextMeasurer, type FontSpec, type TextMeasurer } from './measure';

/**
 * One piece of laid-out text. Horizontal runs are words: `x` is their left
 * edge. Vertical runs are single characters: `x` is the column's center.
 * `y` is the middle of the line or cell. Coordinates are mm from the box's
 * top-left corner.
 */
export interface TextRun {
  text: string;
  x: number;
  y: number;
  /** Left edge of each character (relative to `x`) when letters are spaced out. */
  chars?: number[];
}

export interface TextLayout {
  vertical: boolean;
  font: FontSpec;
  /** Distance between lines (columns for vertical text), mm. */
  lineHeight: number;
  runs: TextRun[];
  /** Size of the text block, mm (the box width when wrapping). */
  width: number;
  height: number;
  /** Size of the text itself: the longest line and all the lines, mm. */
  contentWidth: number;
  contentHeight: number;
  lines: number;
  /** The text does not fit the box. */
  overflow: boolean;
  /** A word was too long for the box and had to be split. */
  broken: boolean;
  /** Font scale applied by shrink-to-fit (1 = as styled). */
  scale: number;
}

export interface LayoutOptions {
  /** The box the text is laid out in, mm. */
  box: { width: number; height: number };
  /** Wrap at the box width (height for vertical text); false keeps each paragraph on one line. */
  wrap: boolean;
  /** Font size multiplier. */
  scale?: number;
  measure?: TextMeasurer;
}

const EPS = 1e-6;

/** The text as displayed (all caps applied). */
export function displayText(text: string, style: Pick<TextStyle, 'allCaps'>): string {
  return style.allCaps ? text.toLocaleUpperCase() : text;
}

export function fontOf(style: TextStyle, scale = 1): FontSpec {
  return {
    family: style.fontFamily,
    weight: style.fontWeight,
    italic: style.italic,
    size: style.fontSize * PT_TO_MM * scale,
  };
}

export function layoutText(text: string, style: TextStyle, options: LayoutOptions): TextLayout {
  const scale = options.scale ?? 1;
  const measure = options.measure ?? getTextMeasurer();
  const font = fontOf(style, scale);
  const content = displayText(text, style);
  return style.orientation === 'vertical'
    ? layoutVertical(content, style, font, scale, options)
    : layoutHorizontal(content, style, font, scale, measure, options);
}

function layoutHorizontal(
  content: string,
  style: TextStyle,
  font: FontSpec,
  scale: number,
  measure: TextMeasurer,
  { box, wrap }: LayoutOptions,
): TextLayout {
  const spacing = style.letterSpacing * font.size;
  const charWidths = (word: string) => [...word].map((ch) => measure(ch, font) + spacing);
  const widthOf = (word: string) =>
    spacing === 0 ? measure(word, font) : charWidths(word).reduce((a, b) => a + b, 0);
  const space = widthOf(' ');
  const maxWidth = wrap ? Math.max(box.width, EPS) : Infinity;
  const lineHeight = font.size * style.lineHeight;

  type Word = { text: string; width: number };
  const lines: { words: Word[]; width: number; last: boolean }[] = [];
  let broken = false;

  for (const paragraph of content.split('\n')) {
    const words: Word[] = [];
    for (const raw of paragraph.split(/ +/)) {
      if (!raw) continue;
      const width = widthOf(raw);
      if (width <= maxWidth + EPS) {
        words.push({ text: raw, width });
        continue;
      }
      // Too long for a line: split it by characters.
      broken = true;
      let chunk = '';
      for (const ch of raw) {
        if (chunk && widthOf(chunk + ch) > maxWidth + EPS) {
          words.push({ text: chunk, width: widthOf(chunk) });
          chunk = '';
        }
        chunk += ch;
      }
      if (chunk) words.push({ text: chunk, width: widthOf(chunk) });
    }
    let line: Word[] = [];
    let lineWidth = 0;
    for (const word of words) {
      if (line.length && lineWidth + space + word.width > maxWidth + EPS) {
        lines.push({ words: line, width: lineWidth, last: false });
        line = [];
        lineWidth = 0;
      }
      lineWidth += (line.length ? space : 0) + word.width;
      line.push(word);
    }
    lines.push({ words: line, width: lineWidth, last: true });
  }

  const natural = Math.max(0, ...lines.map((l) => l.width));
  const height = lines.length * lineHeight;
  const blockWidth = wrap ? box.width : natural;
  const top =
    style.verticalAlign === 'top'
      ? 0
      : style.verticalAlign === 'bottom'
        ? box.height - height
        : (box.height - height) / 2;
  const alignWidth = Math.max(box.width, blockWidth);

  const runs: TextRun[] = [];
  lines.forEach((line, i) => {
    const y = top + (i + 0.5) * lineHeight;
    const justify = style.align === 'justify' && !line.last && line.words.length > 1;
    const gap = justify ? space + (alignWidth - line.width) / (line.words.length - 1) : space;
    let x =
      style.align === 'center'
        ? (alignWidth - line.width) / 2
        : style.align === 'right'
          ? alignWidth - line.width
          : 0;
    for (const word of line.words) {
      const run: TextRun = { text: word.text, x, y };
      if (spacing !== 0) {
        let at = 0;
        run.chars = charWidths(word.text).map((w) => {
          const left = at;
          at += w;
          return left;
        });
      }
      runs.push(run);
      x += word.width + gap;
    }
  });

  return {
    vertical: false,
    font,
    lineHeight,
    runs,
    width: blockWidth,
    height,
    contentWidth: natural,
    contentHeight: height,
    lines: lines.length,
    overflow: height > box.height + 1e-3 || (!wrap && natural > box.width + 1e-3),
    broken,
    scale,
  };
}

/** Characters stacked top to bottom; columns run right to left. */
function layoutVertical(
  content: string,
  style: TextStyle,
  font: FontSpec,
  scale: number,
  { box, wrap }: LayoutOptions,
): TextLayout {
  const cell = font.size * (1 + style.letterSpacing);
  const columnWidth = font.size * style.lineHeight;
  const perColumn = wrap ? Math.max(1, Math.floor((box.height + EPS) / Math.max(cell, EPS))) : Infinity;
  const columns: string[][] = [];
  let broken = false;
  for (const paragraph of content.split('\n')) {
    const chars = [...paragraph];
    if (!chars.length) columns.push([]);
    for (let i = 0; i < chars.length; i += perColumn === Infinity ? chars.length : perColumn) {
      if (i > 0) broken = true;
      columns.push(chars.slice(i, i + (perColumn === Infinity ? chars.length : perColumn)));
    }
  }
  const rows = Math.max(0, ...columns.map((c) => c.length));
  const width = columns.length * columnWidth;
  const naturalHeight = rows * cell;
  const blockHeight = wrap ? box.height : naturalHeight;
  const left =
    style.align === 'left' ? 0 : style.align === 'right' ? box.width - width : (box.width - width) / 2;
  const runs: TextRun[] = [];
  columns.forEach((column, i) => {
    const x = left + width - (i + 0.5) * columnWidth;
    const length = column.length * cell;
    const start =
      style.verticalAlign === 'top'
        ? 0
        : style.verticalAlign === 'bottom'
          ? blockHeight - length
          : (blockHeight - length) / 2;
    column.forEach((ch, j) => {
      if (ch.trim()) runs.push({ text: ch, x, y: start + (j + 0.5) * cell });
    });
  });
  return {
    vertical: true,
    font,
    lineHeight: columnWidth,
    runs,
    width,
    height: blockHeight,
    contentWidth: width,
    contentHeight: naturalHeight,
    lines: columns.length,
    overflow: width > box.width + 1e-3 || naturalHeight > box.height + 1e-3,
    broken,
    scale,
  };
}

/** Smallest box a text can have, so empty text stays clickable. */
function minimumBox(style: TextStyle) {
  const size = style.fontSize * PT_TO_MM;
  return { width: size * 0.6, height: size * style.lineHeight };
}

/**
 * The box size and font scale a text needs for its auto-fit mode. `box` is
 * the current box; the result keeps whichever dimensions the mode leaves alone.
 */
export function fitText(
  text: string,
  style: TextStyle,
  box: { width: number; height: number },
  autoFit: AutoFit,
  measure?: TextMeasurer,
): { width: number; height: number; scale: number } {
  const min = minimumBox(style);
  const vertical = style.orientation === 'vertical';
  if (autoFit === 'autoWidth') {
    const l = layoutText(text, style, { box, wrap: false, measure });
    return {
      width: Math.max(min.width, vertical ? l.width : l.width + 1e-3),
      height: Math.max(vertical ? min.width : min.height, l.height),
      scale: 1,
    };
  }
  if (autoFit === 'growBox') {
    const l = layoutText(text, style, { box, wrap: true, measure });
    return vertical
      ? { width: Math.max(min.height, l.width), height: box.height, scale: 1 }
      : { width: box.width, height: Math.max(min.height, l.height), scale: 1 };
  }
  if (autoFit === 'shrinkText') return { ...box, scale: shrinkScale(text, style, box, measure) };
  return { ...box, scale: 1 };
}

/** The largest font scale (≤ 1) at which the text fits the box without splitting words. */
export function shrinkScale(
  text: string,
  style: TextStyle,
  box: { width: number; height: number },
  measure?: TextMeasurer,
): number {
  const fits = (scale: number) => {
    const l = layoutText(text, style, { box, wrap: true, scale, measure });
    return !l.overflow && !l.broken;
  };
  if (fits(1)) return 1;
  let lo = 0.05;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Lays out text in its box the way it is drawn: shrunk if needed, wrapped unless auto-width. */
export function layoutBoxText(
  text: string,
  style: TextStyle,
  box: { width: number; height: number },
  autoFit: AutoFit,
  measure?: TextMeasurer,
): TextLayout {
  const scale = autoFit === 'shrinkText' ? shrinkScale(text, style, box, measure) : 1;
  return layoutText(text, style, { box, wrap: autoFit !== 'autoWidth', scale, measure });
}
