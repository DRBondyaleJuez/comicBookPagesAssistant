/** A project cut down to some chapters or pages, with only what they use. */
import { assetUses } from '../assets';
import { scopePageIds, type ExportScope } from '../export';
import { flattenElements, type AssetId, type Project } from '../model';
import type { CbpmScope } from './manifest';

/** Font families used by text, balloons and SFX on these pages. */
export function fontFamiliesUsed(project: Project): Set<string> {
  const families = new Set<string>();
  for (const page of Object.values(project.pages)) {
    for (const e of flattenElements(page.elements)) {
      if (e.type === 'text' || e.type === 'balloon') families.add(e.style.fontFamily);
      else if (e.type === 'sfx') families.add(e.fontFamily);
    }
  }
  return families;
}

/**
 * The project as it goes into a file. A whole project keeps everything,
 * unused library images included. Chapters or pages keep their chapters (only
 * the chosen pages), the images and uploaded fonts they use, and the
 * project's styles and settings.
 */
export function subsetProject(project: Project, scope: ExportScope): { project: Project; scope: CbpmScope } {
  if (scope.kind === 'project') return { project, scope: 'project' };
  const keep = new Set(scopePageIds(project, scope));
  const chapters = project.chapters
    .map((c) => ({ ...c, pageIds: c.pageIds.filter((id) => keep.has(id)) }))
    .filter((c) => c.pageIds.length > 0);
  const pages = Object.fromEntries(Object.entries(project.pages).filter(([id]) => keep.has(id as never)));
  const cut: Project = { ...project, chapters, pages, assets: {}, fonts: [] };
  const used = new Set<AssetId>(assetUses(cut).map((u) => u.assetId));
  cut.assets = Object.fromEntries(Object.entries(project.assets).filter(([id]) => used.has(id as AssetId)));
  const families = fontFamiliesUsed(cut);
  cut.fonts = project.fonts.filter((f) => f.source === 'bundled' || families.has(f.family));
  return { project: cut, scope: scope.kind === 'chapters' ? 'chapters' : 'pages' };
}

/** Hashes of every stored file the project needs: images and uploaded fonts. */
export function storedFiles(project: Project): { hash: string; mime: string; kind: 'asset' | 'font' }[] {
  const out = new Map<string, { hash: string; mime: string; kind: 'asset' | 'font' }>();
  for (const a of Object.values(project.assets))
    out.set(a.hash, { hash: a.hash, mime: a.mime, kind: 'asset' });
  for (const f of project.fonts) {
    if (f.source === 'user' && f.hash && !out.has(f.hash)) {
      out.set(f.hash, { hash: f.hash, mime: f.mime ?? 'font/ttf', kind: 'font' });
    }
  }
  return [...out.values()];
}
