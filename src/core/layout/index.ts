import type { Point } from '../model';

export function polygonPath(points: readonly Point[]): string {
  if (points.length === 0) return '';
  return `M${points.map((p) => `${round(p.x)} ${round(p.y)}`).join('L')}Z`;
}

const round = (v: number) => Math.round(v * 100) / 100;

export * from './adapt';
export * from './graph';
export * from './style';
export * from './templates';
export * from './reader';
export * from './spreads';
