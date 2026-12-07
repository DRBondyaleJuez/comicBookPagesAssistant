import { sfxFace, sfxGeometry, textOnlyFont, type SfxFont, type SfxGeometry } from '@core/sfx';
import { cssFont } from '@core/text';
import type { Shadow, SfxElement, SfxFill } from '@core/model';
import { getFontOutlines, type FontFaceSpec } from '@services/fonts';
import { IMAGE_PLACEHOLDER, type ImageResolver } from './images';
import { canvasMeasurer } from './text';

const fallbacks = new Map<string, SfxFont>();

/** A face's outlines when loaded (asking for them otherwise), else a font that draws letters as text. */
export function sfxFontFor(face: FontFaceSpec): SfxFont {
  const outlines = getFontOutlines();
  const loaded = outlines.get(face);
  if (loaded) return loaded;
  if (!outlines.settled(face)) void outlines.load(face);
  const key = cssFont(face, 16);
  let font = fallbacks.get(key);
  if (!font) {
    font = textOnlyFont((text) => canvasMeasurer(text, { ...face, size: 1 }));
    fallbacks.set(key, font);
  }
  return font;
}

/** Clears cached text-only layouts once web fonts load (their widths change). */
export function resetSfxFallbacks() {
  fallbacks.clear();
}

const cache = new WeakMap<SfxElement, { font: SfxFont; geometry: SfxGeometry }>();

/** The SFX's letters in box mm, cached per element version and font. */
export function sfxGeometryOf(e: SfxElement): SfxGeometry {
  const font = sfxFontFor(sfxFace(e));
  const hit = cache.get(e);
  if (hit && hit.font === font) return hit.geometry;
  const geometry = sfxGeometry(e, font);
  cache.set(e, { font, geometry });
  return geometry;
}

function rgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)}, ${alpha})`;
}

type Style = string | CanvasGradient | CanvasPattern;

/** The canvas style for an SFX fill across its box (box coordinates). */
function fillStyle(
  ctx: CanvasRenderingContext2D,
  fill: SfxFill,
  w: number,
  h: number,
  images?: ImageResolver,
): Style {
  switch (fill.type) {
    case 'color':
      return fill.color;
    case 'linear': {
      const a = (fill.angle * Math.PI) / 180;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
      const g = ctx.createLinearGradient(
        w / 2 - dx * half,
        h / 2 - dy * half,
        w / 2 + dx * half,
        h / 2 + dy * half,
      );
      for (const s of fill.stops) g.addColorStop(s.offset, s.color);
      return g;
    }
    case 'radial': {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
      for (const s of fill.stops) g.addColorStop(s.offset, s.color);
      return g;
    }
    case 'pattern': {
      const source = images?.source(fill.assetId);
      const asset = images?.asset(fill.assetId);
      const pattern = source ? ctx.createPattern(source, 'repeat') : null;
      if (!pattern) return IMAGE_PLACEHOLDER;
      const px = (source as { width?: number }).width || asset?.width || 1;
      pattern.setTransform(new DOMMatrix().scale(fill.size / px));
      return pattern;
    }
  }
}

/** Device pixels per mm of the current transform. */
function deviceScale(ctx: CanvasRenderingContext2D) {
  const t = ctx.getTransform();
  return Math.hypot(t.a, t.b) || 1;
}

const TEXT_PX = 100;

/**
 * Paints the letters once: filled, or stroked with a width (mm). Outlined
 * letters are traced as one path; letters without outlines are drawn as text
 * through their warp matrix.
 */
function paintLetters(
  ctx: CanvasRenderingContext2D,
  e: SfxElement,
  g: SfxGeometry,
  style: Style,
  strokeWidth: number | null,
) {
  if (strokeWidth !== null && strokeWidth <= 0) return;
  ctx.beginPath();
  let traced = false;
  for (const glyph of g.glyphs) {
    if (!glyph.contours) continue;
    for (const poly of glyph.contours) {
      ctx.moveTo(poly[0]!.x, poly[0]!.y);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i]!.x, poly[i]!.y);
      ctx.closePath();
      traced = true;
    }
  }
  if (traced) {
    if (strokeWidth === null) {
      ctx.fillStyle = style;
      ctx.fill('nonzero');
    } else {
      ctx.strokeStyle = style;
      ctx.lineWidth = strokeWidth;
      ctx.stroke();
    }
  }
  const font = cssFont(sfxFace(e), TEXT_PX);
  for (const glyph of g.glyphs) {
    if (glyph.contours) continue;
    const [a, b, c, d, tx, ty] = glyph.matrix;
    // Millimetres per unit once scaled down to the 100 px font.
    const unit = Math.sqrt(Math.abs(a * d - b * c)) / TEXT_PX || 1;
    ctx.save();
    ctx.transform(a, b, c, d, tx, ty);
    ctx.scale(1 / TEXT_PX, 1 / TEXT_PX);
    ctx.font = font;
    ctx.textBaseline = 'alphabetic';
    if (strokeWidth === null) {
      ctx.fillStyle = style;
      ctx.fillText(glyph.char, 0, 0);
    } else {
      ctx.strokeStyle = style;
      ctx.lineWidth = strokeWidth / unit;
      ctx.strokeText(glyph.char, 0, 0);
    }
    ctx.restore();
  }
}

/** Total width of the stacked outlines, mm. */
export function sfxOutlineWidth(e: Pick<SfxElement, 'outlines'>): number {
  return e.outlines.reduce((sum, o) => sum + o.width, 0);
}

/** The letters' silhouette: fill plus every outline, in one color. */
function paintSilhouette(ctx: CanvasRenderingContext2D, e: SfxElement, g: SfxGeometry, color: string) {
  const outer = sfxOutlineWidth(e);
  if (outer > 0) paintLetters(ctx, e, g, color, outer * 2);
  paintLetters(ctx, e, g, color, null);
}

function drawShadowOnly(ctx: CanvasRenderingContext2D, shadow: Shadow, draw: () => void) {
  const t = ctx.getTransform();
  const k = deviceScale(ctx);
  const shift = 100000 / k;
  ctx.save();
  ctx.shadowColor = rgba(shadow.color, shadow.opacity);
  ctx.shadowBlur = shadow.blur * k;
  ctx.shadowOffsetX = shadow.offsetX * k - t.a * shift;
  ctx.shadowOffsetY = shadow.offsetY * k - t.b * shift;
  ctx.translate(shift, 0);
  draw();
  ctx.restore();
}

/**
 * Draws SFX lettering in its box's coordinates (0,0 = top-left): shadow, then
 * the extruded depth, then the outlines from the outermost in, then the fill.
 */
export function drawSfx(ctx: CanvasRenderingContext2D, e: SfxElement, images?: ImageResolver) {
  const g = sfxGeometryOf(e);
  if (!g.glyphs.length) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const extrude = e.extrude && e.extrude.depth > 0 ? e.extrude : null;
  const steps = extrude ? Math.min(60, Math.max(1, Math.ceil((extrude.depth * deviceScale(ctx)) / 1.5))) : 0;
  const dir = extrude
    ? { x: Math.cos((extrude.angle * Math.PI) / 180), y: Math.sin((extrude.angle * Math.PI) / 180) }
    : { x: 0, y: 0 };
  const body = (color: string) => {
    for (let i = steps; i >= 1; i--) {
      const d = (extrude!.depth * i) / steps;
      ctx.save();
      ctx.translate(dir.x * d, dir.y * d);
      paintSilhouette(ctx, e, g, color);
      ctx.restore();
    }
  };
  if (e.shadow) {
    drawShadowOnly(ctx, e.shadow, () => {
      body('#000000');
      paintSilhouette(ctx, e, g, '#000000');
    });
  }
  if (extrude) body(extrude.color);
  // Outlines stack outward: each is drawn at the running width, outermost first.
  let running = sfxOutlineWidth(e);
  for (let i = e.outlines.length - 1; i >= 0; i--) {
    const o = e.outlines[i]!;
    paintLetters(ctx, e, g, o.color, running * 2);
    running -= o.width;
  }
  paintLetters(ctx, e, g, fillStyle(ctx, e.fill, e.width, e.height, images), null);
  ctx.restore();
}
