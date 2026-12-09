/**
 * A big generated project for performance work: hundreds of pages, each with
 * a built-in layout whose panels show images, plus a caption per page. The
 * images are passed in (their bytes live in the asset store); they are used
 * in turn, so every image appears at least once when there are enough panels.
 */
import { builtinTemplates, instantiateLayout } from '../layout';
import {
  createImageFill,
  createProject,
  createTextElement,
  defaultSettings,
  liveArea,
  newId,
  orderedPageIds,
  type AssetRef,
  type Project,
} from '../model';

export interface LargeProjectOptions {
  name?: string;
  pages?: number;
  chapters?: number;
}

/** Layouts with many panels, so a few hundred pages use a couple of thousand images. */
const LAYOUTS = ['grid-2x3', 'grid-3x3', 'conversation', 'big-top-3', 'rows-3', 'widescreen', 'grid-2x2'];

export function generateLargeProject(
  assets: readonly AssetRef[],
  options: LargeProjectOptions = {},
): Project {
  const pages = options.pages ?? 300;
  const chapters = Math.max(1, Math.min(options.chapters ?? 10, pages));
  const settings = defaultSettings();
  const project = createProject({
    name: options.name ?? `Performance test (${pages} pages, ${assets.length} images)`,
    settings,
    chapters,
    pagesPerChapter: 1,
  });
  // Spread the pages over the chapters.
  const extra = pages - chapters;
  const template = project.pages[orderedPageIds(project)[0]!]!;
  project.chapters.forEach((chapter, c) => {
    const want = Math.floor(extra / chapters) + (c < extra % chapters ? 1 : 0);
    for (let i = 0; i < want; i++) {
      const id = newId('page');
      project.pages[id] = { ...structuredClone(template), id };
      chapter.pageIds.push(id);
    }
  });

  for (const asset of assets) project.assets[asset.id] = asset;
  const live = liveArea(settings);
  const layouts = builtinTemplates()
    .filter((t) => LAYOUTS.includes(t.id.replace('tpl_builtin-', '')))
    .map((t) => ({ t, panels: t.layout.panels.length }))
    .sort((a, b) => a.panels - b.panels);
  const ids = orderedPageIds(project);
  let next = 0;
  ids.forEach((pageId, i) => {
    const page = project.pages[pageId]!;
    // Enough panels per page that every image gets used, varied from page to page.
    const need = Math.ceil((assets.length - next) / (ids.length - i));
    const fits = layouts.filter((l) => l.panels >= need);
    const pool = fits.length ? fits : [layouts[layouts.length - 1]!];
    const tpl = pool[i % pool.length]!.t;
    page.layout = instantiateLayout(tpl.layout, live, settings.defaultGutter);
    page.title = `Page ${i + 1}`;
    for (const panel of page.layout.panels) {
      const asset = assets.length ? assets[next++ % assets.length] : undefined;
      if (asset) panel.fill = { type: 'image', image: createImageFill(asset.id) };
    }
    page.elements = [
      createTextElement(
        { x: live.x + 4, y: live.y + live.height - 14, width: 60, height: 10 },
        `Page ${i + 1}. Generated for performance testing.`,
      ),
    ];
  });
  return project;
}
