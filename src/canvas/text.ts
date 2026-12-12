import { cssFont, setTextMeasurer, type FontSpec, type TextLayout, type TextMeasurer } from '@core/text';
import type { Element, Project, TextStyle } from '@core/model';

// ---------- measuring ----------

const MEASURE_PX = 100;
let measureCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();

function context() {
  if (!measureCtx) {
    measureCtx =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(1, 1).getContext('2d')
        : document.createElement('canvas').getContext('2d');
  }
  return measureCtx;
}

/** Measures with the browser's text engine (at 100 px, scaled to the font size). */
export const canvasMeasurer: TextMeasurer = (text, font) => {
  const css = cssFont(font, MEASURE_PX);
  const key = `${css}\u0000${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    const ctx = context();
    if (!ctx) return text.length * font.size * 0.55;
    ctx.font = css;
    w = ctx.measureText(text).width;
    if (widths.size > 20000) widths.clear();
    widths.set(key, w);
  }
  return (w * font.size) / MEASURE_PX;
};

let installed = false;

/** Makes every text layout in the app use real font metrics. */
export function installTextMeasurer(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  setTextMeasurer(canvasMeasurer);
  document.fonts?.addEventListener('loadingdone', () => {
    widths.clear();
    for (const listener of fontListeners) listener();
  });
}

// ---------- font loading ----------

const fontListeners = new Set<() => void>();
const loading = new Map<string, Promise<void>>();

/** Called whenever a web font finishes loading (metrics may have changed). */
export function onFontsLoaded(listener: () => void): () => void {
  fontListeners.add(listener);
  return () => fontListeners.delete(listener);
}

function faceKey(font: Omit<FontSpec, 'size'>) {
  return cssFont(font, 16);
}

/**
 * Loads the faces these fonts need. Canvas text does not trigger web font
 * downloads by itself, so everything that draws text asks for its fonts first.
 */
export function loadFonts(fonts: Iterable<Omit<FontSpec, 'size'>>): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const waits: Promise<void>[] = [];
  for (const font of fonts) {
    const key = faceKey(font);
    if (document.fonts.check(key)) continue;
    let p = loading.get(key);
    if (!p) {
      p = document.fonts
        .load(key)
        .then(() => {
          widths.clear();
        })
        .catch(() => {})
        .finally(() => loading.delete(key));
      loading.set(key, p);
    }
    waits.push(p);
  }
  return Promise.all(waits).then(() => {});
}

/** The faces of a comic's text styles, which new balloons and text are measured with. */
export const styleFonts = ({ textStyles }: Pick<Project, 'textStyles'>): Omit<FontSpec, 'size'>[] =>
  textStyles.map(({ style }) => ({
    family: style.fontFamily,
    weight: style.fontWeight,
    italic: style.italic,
  }));

/** Whether every face is ready to draw. */
export function fontsReady(fonts: Iterable<Omit<FontSpec, 'size'>>): boolean {
  if (typeof document === 'undefined' || !document.fonts) return true;
  for (const font of fonts) if (!document.fonts.check(faceKey(font))) return false;
  return true;
}

/** The faces used by text in these elements. */
export function fontsOf(elements: readonly Element[]): Omit<FontSpec, 'size'>[] {
  const seen = new Map<string, Omit<FontSpec, 'size'>>();
  const visit = (list: readonly Element[]) => {
    for (const e of list) {
      if (e.type === 'group') visit(e.children);
      else if (e.type === 'text' || e.type === 'balloon') {
        const f = { family: e.style.fontFamily, weight: e.style.fontWeight, italic: e.style.italic };
        seen.set(faceKey(f), f);
      } else if (e.type === 'sfx') {
        const f = { family: e.fontFamily, weight: e.fontWeight, italic: e.italic };
        seen.set(faceKey(f), f);
      }
    }
  };
  visit(elements);
  return [...seen.values()];
}

// ---------- drawing ----------

function rgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)}, ${alpha})`;
}

/**
 * Draws laid-out text at the origin of the current transform (the box's
 * top-left corner). The outline sits outside the letters: it is stroked at
 * twice its width under the fill. Shadows are drawn once, under everything.
 */
export function drawTextLayout(
  ctx: CanvasRenderingContext2D,
  layout: TextLayout,
  style: TextStyle,
  options: { fill?: string | CanvasGradient | CanvasPattern } = {},
): void {
  if (!layout.runs.length) return;
  ctx.save();
  ctx.font = cssFont(layout.font, layout.font.size);
  ctx.textBaseline = 'middle';
  ctx.textAlign = layout.vertical ? 'center' : 'left';
  const each = (draw: (text: string, x: number, y: number) => void) => {
    for (const run of layout.runs) {
      if (!run.chars) draw(run.text, run.x, run.y);
      else [...run.text].forEach((ch, i) => draw(ch, run.x + run.chars![i]!, run.y));
    }
  };
  const outline = style.outline.width > 0 ? style.outline.width * 2 * layout.scale : 0;
  const shadow = style.shadow;
  const setShadow = (on: boolean) => {
    if (!on || !shadow) {
      ctx.shadowColor = 'transparent';
      return;
    }
    // Shadow sizes are in device pixels: scale them with the current transform.
    const t = ctx.getTransform();
    const k = Math.hypot(t.a, t.b);
    ctx.shadowColor = rgba(shadow.color, shadow.opacity);
    ctx.shadowBlur = shadow.blur * k;
    ctx.shadowOffsetX = shadow.offsetX * k;
    ctx.shadowOffsetY = shadow.offsetY * k;
  };
  if (outline > 0) {
    ctx.lineWidth = outline;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = style.outline.color;
    setShadow(true);
    each((t, x, y) => ctx.strokeText(t, x, y));
    setShadow(false);
  } else {
    setShadow(true);
  }
  ctx.fillStyle = options.fill ?? style.color;
  each((t, x, y) => ctx.fillText(t, x, y));
  ctx.restore();
}
