/**
 * Comic effects on the canvas: screentone patterns for tone fills, focus and
 * speed lines, paper textures and panel drop shadows. The shapes come from
 * @core/fx, so the editor, the export and the effect previews agree.
 */
import Konva from 'konva';
import { focusLines, speedLines, textureTile, toneCell, toneDot, type FxPreset } from '@core/fx';
import { seededRandom } from '@core/geometry';
import type { FxElement, Point, Shadow, Tone } from '@core/model';
import { nativeContext } from './images';

/** Tile pixels per screen cell for dots and lines (noise uses 2 per cell). */
const CELL_PX = 32;
const TEXTURE_PX = 256;

const tiles = new Map<string, { image: HTMLCanvasElement; pxPerCell: number }>();

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/** A repeating tile for a screentone, cached by its look. */
export function toneTile(tone: Tone): { image: HTMLCanvasElement; pxPerCell: number } {
  const value = Math.round(tone.value * 1000) / 1000;
  const key = `${tone.pattern}|${value}|${tone.color}|${tone.background ?? ''}`;
  const hit = tiles.get(key);
  if (hit) return hit;
  let result: { image: HTMLCanvasElement; pxPerCell: number };
  if (tone.pattern === 'noise') {
    const size = 128;
    const image = makeCanvas(size, size);
    const ctx = image.getContext('2d')!;
    if (tone.background) {
      ctx.fillStyle = tone.background;
      ctx.fillRect(0, 0, size, size);
    }
    ctx.fillStyle = tone.color;
    const rand = seededRandom('tone-noise');
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (rand() < value) ctx.fillRect(x, y, 1, 1);
    result = { image, pxPerCell: 2 };
  } else {
    const c = CELL_PX;
    const image = makeCanvas(c, c);
    const ctx = image.getContext('2d')!;
    if (tone.background) {
      ctx.fillStyle = tone.background;
      ctx.fillRect(0, 0, c, c);
    }
    ctx.fillStyle = tone.color;
    if (tone.pattern === 'lines') {
      ctx.fillRect(0, (c * (1 - value)) / 2, c, c * value);
    } else {
      const { radius, inverted } = toneDot(value);
      if (!inverted) {
        ctx.beginPath();
        ctx.arc(c / 2, c / 2, radius * c, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Past the point where dots touch, paper dots shrink at the cell corners.
        ctx.fillRect(0, 0, c, c);
        if (tone.background) ctx.fillStyle = tone.background;
        else ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        for (const [x, y] of [
          [0, 0],
          [c, 0],
          [0, c],
          [c, c],
        ] as const) {
          ctx.moveTo(x + radius * c, y);
          ctx.arc(x, y, radius * c, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }
    result = { image, pxPerCell: c };
  }
  tiles.set(key, result);
  return result;
}

/** Konva fill settings for a screentone (sized in mm by its ruling, turned by its angle). */
export function toneFillProps(tone: Tone): Konva.ShapeConfig {
  const { image, pxPerCell } = toneTile(tone);
  const s = toneCell(tone.lpi) / pxPerCell;
  return {
    fillPriority: 'pattern',
    fillPatternImage: image as unknown as HTMLImageElement,
    fillPatternScale: { x: s, y: s },
    fillPatternRotation: tone.angle,
    fillPatternRepeat: 'repeat',
  };
}

/** A texture tile as an opaque gray canvas, cached. */
export function textureCanvas(kind: Parameters<typeof textureTile>[0], seed: number): HTMLCanvasElement {
  const key = `texture|${kind}|${seed}`;
  const hit = tiles.get(key);
  if (hit) return hit.image;
  const gray = textureTile(kind, TEXTURE_PX, seed);
  const image = makeCanvas(TEXTURE_PX, TEXTURE_PX);
  const ctx = image.getContext('2d')!;
  const data = ctx.createImageData(TEXTURE_PX, TEXTURE_PX);
  gray.forEach((g, i) => data.data.set([g, g, g, 255], i * 4));
  ctx.putImageData(data, 0, 0);
  tiles.set(key, { image, pxPerCell: 1 });
  return image;
}

/** The line polygons of a focus or speed effect, in page mm. */
export function fxPolygons(e: FxElement): Point[][] {
  const box = { x: e.x, y: e.y, width: e.width, height: e.height };
  if (e.effect.kind === 'focus') return focusLines(box, e.effect);
  if (e.effect.kind === 'speed') return speedLines(box, e.effect);
  return [];
}

function tracePolygons(ctx: CanvasRenderingContext2D, polygons: Point[][]) {
  ctx.beginPath();
  for (const poly of polygons) {
    poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
}

/**
 * The node of an effect element, drawn in page mm inside its box. Lines can be
 * clicked; textures let clicks through (select them in the layers list).
 */
export function fxNode(e: FxElement): Konva.Shape {
  const blend = (e.blendMode === 'normal' ? 'source-over' : e.blendMode) as GlobalCompositeOperation;
  const box = { x: e.x, y: e.y, width: e.width, height: e.height };
  if (e.effect.kind === 'texture') {
    const s = e.effect.scale / TEXTURE_PX;
    return new Konva.Rect({
      name: 'fx',
      ...box,
      listening: false,
      globalCompositeOperation: blend,
      fillPriority: 'pattern',
      fillPatternImage: textureCanvas(e.effect.texture, e.effect.seed) as unknown as HTMLImageElement,
      fillPatternScale: { x: s, y: s },
      fillPatternRepeat: 'repeat',
    });
  }
  const polygons = fxPolygons(e);
  // The node sits at the box with its size (so the transformer knows its
  // bounds) and draws the page-mm polygons shifted back into place.
  const clipBox = (ctx: CanvasRenderingContext2D) => {
    ctx.beginPath();
    ctx.rect(0, 0, box.width, box.height);
    ctx.clip();
    ctx.translate(-box.x, -box.y);
  };
  return new Konva.Shape({
    name: 'fx',
    ...box,
    fill: e.color,
    stroke: e.color,
    strokeWidth: 0,
    strokeEnabled: false,
    hitStrokeWidth: 2,
    globalCompositeOperation: blend,
    sceneFunc(ctx, shape) {
      const n = nativeContext(ctx as unknown as { _context: unknown });
      n.save();
      clipBox(n);
      tracePolygons(n, polygons);
      ctx.fillShape(shape);
      n.restore();
    },
    hitFunc(ctx, shape) {
      const n = nativeContext(ctx as unknown as { _context: unknown });
      n.save();
      clipBox(n);
      tracePolygons(n, polygons);
      ctx.fillStrokeShape(shape);
      n.restore();
    },
  });
}

/** Device pixels per mm of the current transform. */
function deviceScale(ctx: CanvasRenderingContext2D) {
  const t = ctx.getTransform();
  return Math.hypot(t.a, t.b) || 1;
}

/**
 * A panel's drop shadow: only the part outside the panel is drawn, so it
 * works under panels with any fill (or none).
 */
export function panelShadowNode(
  outline: (ctx: CanvasRenderingContext2D) => void,
  shadow: Shadow,
): Konva.Shape {
  return new Konva.Shape({
    name: 'panel-shadow',
    listening: false,
    sceneFunc(ctx) {
      const n = nativeContext(ctx as unknown as { _context: unknown });
      const k = deviceScale(n);
      n.save();
      // Clip to everything except the panel.
      n.beginPath();
      n.rect(-1e5, -1e5, 2e5, 2e5);
      outline(n);
      n.clip('evenodd');
      n.globalAlpha *= shadow.opacity;
      n.shadowColor = shadow.color;
      n.shadowBlur = shadow.blur * k;
      n.shadowOffsetX = shadow.offsetX * k;
      n.shadowOffsetY = shadow.offsetY * k;
      n.fillStyle = shadow.color;
      n.beginPath();
      outline(n);
      n.fill();
      n.restore();
    },
  });
}

/** Paper and ink of the gallery previews (the page colors, not UI colors). */
const PREVIEW_PAPER = '#ffffff';
const PREVIEW_INK = '#17161c';

/**
 * Draws a preset's look into a small canvas for the effects gallery: lines
 * and textures over a page, tones in a panel, shadows under one.
 */
export function drawFxPreview(canvas: HTMLCanvasElement, preset: FxPreset) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = PREVIEW_PAPER;
  ctx.fillRect(0, 0, w, h);
  // Previews are 40 mm wide, so line widths and screens read at a glance.
  const k = w / 40;
  ctx.scale(k, k);
  const box = { x: 0, y: 0, width: w / k, height: h / k };
  if (preset.type === 'element') {
    const e = { ...box, effect: preset.effect } as FxElement;
    ctx.globalAlpha = preset.opacity ?? 1;
    if (preset.effect.kind === 'texture') {
      const s = preset.effect.scale / TEXTURE_PX / 2;
      const pattern = ctx.createPattern(textureCanvas(preset.effect.texture, preset.effect.seed), 'repeat');
      if (pattern) {
        pattern.setTransform(new DOMMatrix().scale(s, s));
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, box.width, box.height);
      }
    } else {
      ctx.fillStyle = preset.color ?? PREVIEW_INK;
      tracePolygons(ctx, fxPolygons(e));
      ctx.fill();
    }
  } else {
    const panel = { x: 5, y: 5, width: box.width - 10, height: box.height - 10 };
    if (preset.type === 'shadow') {
      const d = deviceScale(ctx);
      ctx.save();
      ctx.globalAlpha = preset.shadow.opacity;
      ctx.shadowColor = preset.shadow.color;
      ctx.shadowBlur = preset.shadow.blur * d;
      ctx.shadowOffsetX = preset.shadow.offsetX * d;
      ctx.shadowOffsetY = preset.shadow.offsetY * d;
      ctx.fillStyle = preset.shadow.color;
      ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
      ctx.restore();
      ctx.fillStyle = PREVIEW_PAPER;
      ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
    } else {
      const { image, pxPerCell } = toneTile(preset.tone);
      const pattern = ctx.createPattern(image, 'repeat');
      if (pattern) {
        // Coarser than print so the screen shows in a thumbnail.
        const s = (toneCell(preset.tone.lpi) * 3) / pxPerCell;
        pattern.setTransform(new DOMMatrix().rotate(preset.tone.angle).scale(s, s));
        ctx.fillStyle = pattern;
        ctx.fillRect(panel.x, panel.y, panel.width, panel.height);
      }
    }
    ctx.strokeStyle = PREVIEW_INK;
    ctx.lineWidth = 0.6;
    ctx.strokeRect(panel.x, panel.y, panel.width, panel.height);
  }
  ctx.restore();
}
