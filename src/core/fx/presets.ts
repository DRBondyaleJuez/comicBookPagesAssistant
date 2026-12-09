/**
 * The effects gallery: ready-made focus and speed lines, screentones, paper
 * textures and panel shadows. Line and texture presets add an effect element;
 * tones fill the selected panels or shapes; shadows go on panels.
 */
import type { BlendMode, FxEffect, Shadow, Tone } from '../model';

export type FxPresetGroup = 'focus' | 'speed' | 'tone' | 'texture' | 'shadow';

interface PresetBase {
  id: string;
  name: string;
  group: FxPresetGroup;
}

export type FxPreset =
  | (PresetBase & {
      type: 'element';
      effect: FxEffect;
      color?: string;
      blendMode?: BlendMode;
      opacity?: number;
    })
  | (PresetBase & { type: 'tone'; tone: Tone })
  | (PresetBase & { type: 'shadow'; shadow: Shadow });

export const FX_GROUP_LABELS: Record<FxPresetGroup, string> = {
  focus: 'Focus lines',
  speed: 'Speed lines',
  tone: 'Screentone',
  texture: 'Paper texture',
  shadow: 'Panel shadow',
};

const focus = (center = { x: 0.5, y: 0.5 }) => ({ kind: 'focus' as const, center, seed: 1 });
const speed = { kind: 'speed' as const, seed: 1 };
const tone = (pattern: Tone['pattern'], value: number, lpi = 50, angle = 45): Tone => ({
  pattern,
  lpi,
  angle,
  value,
  color: '#17161c',
  background: null,
});

export const FX_PRESETS: FxPreset[] = [
  {
    id: 'focus-dramatic',
    name: 'Dramatic',
    group: 'focus',
    type: 'element',
    effect: { ...focus(), count: 140, thickness: 1.6, variation: 0.6, innerRadius: 0.45 },
  },
  {
    id: 'focus-soft',
    name: 'Soft',
    group: 'focus',
    type: 'element',
    effect: { ...focus(), count: 80, thickness: 0.8, variation: 0.4, innerRadius: 0.65 },
    opacity: 0.6,
  },
  {
    id: 'focus-shock',
    name: 'Shock',
    group: 'focus',
    type: 'element',
    effect: { ...focus(), count: 260, thickness: 2.4, variation: 0.8, innerRadius: 0.3 },
  },
  {
    id: 'focus-corner',
    name: 'Off-center',
    group: 'focus',
    type: 'element',
    effect: { ...focus({ x: 0.7, y: 0.35 }), count: 120, thickness: 1.4, variation: 0.6, innerRadius: 0.35 },
  },
  {
    id: 'speed-horizontal',
    name: 'Rushing',
    group: 'speed',
    type: 'element',
    effect: { ...speed, angle: 0, count: 60, thickness: 0.9, variation: 0.6, taper: 1, length: 0.55 },
  },
  {
    id: 'speed-diagonal',
    name: 'Diagonal',
    group: 'speed',
    type: 'element',
    effect: { ...speed, angle: 35, count: 70, thickness: 1, variation: 0.6, taper: 1, length: 0.6 },
  },
  {
    id: 'speed-fall',
    name: 'Falling',
    group: 'speed',
    type: 'element',
    effect: { ...speed, angle: 90, count: 50, thickness: 0.8, variation: 0.5, taper: 0.8, length: 0.7 },
  },
  {
    id: 'speed-blur',
    name: 'Motion blur',
    group: 'speed',
    type: 'element',
    effect: { ...speed, angle: 0, count: 140, thickness: 0.6, variation: 0.8, taper: 0.3, length: 0.9 },
    opacity: 0.5,
  },
  { id: 'tone-10', name: 'Dots 10 %', group: 'tone', type: 'tone', tone: tone('dots', 0.1) },
  { id: 'tone-30', name: 'Dots 30 %', group: 'tone', type: 'tone', tone: tone('dots', 0.3) },
  { id: 'tone-60', name: 'Dots 60 %', group: 'tone', type: 'tone', tone: tone('dots', 0.6) },
  { id: 'tone-coarse', name: 'Pop dots', group: 'tone', type: 'tone', tone: tone('dots', 0.25, 12, 15) },
  { id: 'tone-lines', name: 'Lines', group: 'tone', type: 'tone', tone: tone('lines', 0.3, 40, 45) },
  { id: 'tone-noise', name: 'Grit', group: 'tone', type: 'tone', tone: tone('noise', 0.25, 60, 0) },
  {
    id: 'texture-paper',
    name: 'Paper',
    group: 'texture',
    type: 'element',
    effect: { kind: 'texture', texture: 'paper', scale: 80, seed: 1 },
  },
  {
    id: 'texture-grain',
    name: 'Grain',
    group: 'texture',
    type: 'element',
    effect: { kind: 'texture', texture: 'grain', scale: 30, seed: 1 },
  },
  {
    id: 'texture-canvas',
    name: 'Canvas',
    group: 'texture',
    type: 'element',
    effect: { kind: 'texture', texture: 'canvas', scale: 40, seed: 1 },
    opacity: 0.7,
  },
  {
    id: 'texture-newsprint',
    name: 'Newsprint',
    group: 'texture',
    type: 'element',
    effect: { kind: 'texture', texture: 'newsprint', scale: 60, seed: 1 },
  },
  {
    id: 'shadow-soft',
    name: 'Soft',
    group: 'shadow',
    type: 'shadow',
    shadow: { color: '#000000', opacity: 0.35, blur: 2.5, offsetX: 1.2, offsetY: 1.6 },
  },
  {
    id: 'shadow-hard',
    name: 'Hard',
    group: 'shadow',
    type: 'shadow',
    shadow: { color: '#17161c', opacity: 1, blur: 0, offsetX: 1.5, offsetY: 1.5 },
  },
  {
    id: 'shadow-float',
    name: 'Floating',
    group: 'shadow',
    type: 'shadow',
    shadow: { color: '#000000', opacity: 0.3, blur: 5, offsetX: 0, offsetY: 3 },
  },
];

export function fxPreset(id: string): FxPreset | undefined {
  return FX_PRESETS.find((p) => p.id === id);
}
