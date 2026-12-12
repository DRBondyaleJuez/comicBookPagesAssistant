import { customAlphabet } from 'nanoid';

/** Prefix for every kind of id, so an id says what it points to. */
export const ID_PREFIX = {
  project: 'prj',
  chapter: 'chp',
  page: 'pg',
  node: 'nd',
  edge: 'ed',
  panel: 'pnl',
  element: 'el',
  asset: 'ast',
  font: 'fnt',
  template: 'tpl',
  adjustment: 'adj',
  preset: 'pst',
  exportPreset: 'exp',
  textStyle: 'tst',
  gradient: 'grd',
  snapshot: 'snp',
} as const;

export type IdKind = keyof typeof ID_PREFIX;
export type IdOf<K extends IdKind> = `${(typeof ID_PREFIX)[K]}_${string}`;

export type ProjectId = IdOf<'project'>;
export type ChapterId = IdOf<'chapter'>;
export type PageId = IdOf<'page'>;
export type NodeId = IdOf<'node'>;
export type EdgeId = IdOf<'edge'>;
export type PanelId = IdOf<'panel'>;
export type ElementId = IdOf<'element'>;
export type AssetId = IdOf<'asset'>;
export type FontId = IdOf<'font'>;
export type TemplateId = IdOf<'template'>;
export type AdjustmentId = IdOf<'adjustment'>;
export type GradientId = IdOf<'gradient'>;
export type TextStyleId = IdOf<'textStyle'>;
export type ExportPresetId = IdOf<'exportPreset'>;

const random = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', 12);

export function newId<K extends IdKind>(kind: K): IdOf<K> {
  return `${ID_PREFIX[kind]}_${random()}` as IdOf<K>;
}

export function isIdOf<K extends IdKind>(kind: K, value: unknown): value is IdOf<K> {
  return typeof value === 'string' && value.startsWith(`${ID_PREFIX[kind]}_`) && value.length > 4;
}
