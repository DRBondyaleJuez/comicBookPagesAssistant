import { z } from 'zod';
import { assetUses } from '../../assets';
import { fontFamiliesUsed } from '../../files';
import { adaptPage, geometryChanged } from '../../layout';
import {
  ChapterIdSchema,
  ProjectSchema,
  clonePageWithNewIds,
  flattenElements,
  newId,
  type AssetId,
  type ChapterId,
  type Page,
  type PageId,
  type Project,
  type TextStyleId,
} from '../../model';
import { CommandError, defineCommand } from '../types';
import { requireChapter } from './helpers';

/** Replaces, in place, every `key` property whose value is in `map` (asset or style references). */
function remapKey(value: unknown, key: string, map: Map<string, string>): void {
  if (Array.isArray(value)) {
    for (const v of value) remapKey(v, key, map);
  } else if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      if (k === key && typeof v === 'string' && map.has(v)) obj[k] = map.get(v);
      else if (v && typeof v === 'object') remapKey(v, key, map);
    }
  }
}

/**
 * Brings chapters (or their pages) from another project, such as a .cbpm
 * file, into this one. Pages and everything on them get new ids; images are
 * matched by content so a file already in the library is not added twice;
 * uploaded fonts and linked text styles come along; pages of another size
 * are scaled to this project's page size. Returns the new page and chapter
 * ids. The image and font bytes must already be in the asset store.
 */
export const importProjectFile = defineCommand({
  type: 'project.importFile',
  payload: z.object({
    source: ProjectSchema,
    /** Source chapters to bring in (default: all). */
    chapterIds: z.array(ChapterIdSchema).optional(),
    into: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('newChapters') }),
      z.object({ kind: z.literal('chapter'), chapterId: ChapterIdSchema, index: z.number().int().min(0) }),
    ]),
  }),
  label: () => 'Import pages from file',
  apply: (draft, { source, chapterIds, into }) => {
    const wanted = chapterIds ? new Set(chapterIds) : null;
    const chapters = source.chapters.filter((c) => !wanted || wanted.has(c.id as ChapterId));
    const sourcePages = chapters.flatMap((c) => c.pageIds.flatMap((id) => source.pages[id] ?? []));
    if (!sourcePages.length) throw new CommandError('empty', 'There are no pages to import');

    // Only what the imported pages use.
    const picked: Project = {
      ...source,
      chapters,
      pages: Object.fromEntries(sourcePages.map((p) => [p.id, p])),
    };

    // Images: reuse the library's copy of the same file, else add it (with a new id if taken).
    const assetMap = new Map<string, string>();
    for (const assetId of new Set(assetUses(picked).map((u) => u.assetId))) {
      const ref = source.assets[assetId];
      if (!ref) continue;
      const same = Object.values(draft.assets).find((a) => a.hash === ref.hash);
      if (same) {
        assetMap.set(assetId, same.id);
        continue;
      }
      const id = (draft.assets[assetId] ? newId('asset') : assetId) as AssetId;
      draft.assets[id] = { ...ref, id };
      assetMap.set(assetId, id);
    }

    // Uploaded fonts the pages use.
    const families = fontFamiliesUsed(picked);
    for (const font of source.fonts) {
      if (font.source !== 'user' || !families.has(font.family)) continue;
      if (draft.fonts.some((f) => f.hash && f.hash === font.hash)) continue;
      draft.fonts.push({ ...font, id: draft.fonts.some((f) => f.id === font.id) ? newId('font') : font.id });
    }

    // Linked text styles: same id or same name in this project, else added.
    const styleMap = new Map<string, string>();
    const usedStyles = new Set(
      sourcePages.flatMap((p) =>
        flattenElements(p.elements).flatMap((e) =>
          (e.type === 'text' || e.type === 'balloon') && e.styleId ? [e.styleId] : [],
        ),
      ),
    );
    for (const styleId of usedStyles) {
      const def = source.textStyles.find((s) => s.id === styleId);
      if (!def || draft.textStyles.some((s) => s.id === styleId)) continue;
      const named = draft.textStyles.find((s) => s.name.toLowerCase() === def.name.toLowerCase());
      if (named) styleMap.set(styleId, named.id);
      else draft.textStyles.push({ ...structuredClone(def), id: def.id as TextStyleId });
    }

    const resize = geometryChanged(source.settings, draft.settings);
    const copyPage = (page: Page): Page => {
      const copy = clonePageWithNewIds(page);
      remapKey(copy, 'assetId', assetMap);
      remapKey(copy.elements, 'styleId', styleMap);
      if (resize) adaptPage(copy, source.settings, draft.settings, 'scale');
      return copy;
    };

    const pageIds: PageId[] = [];
    const newChapterIds: ChapterId[] = [];
    const placed = chapters.map((c) => {
      const ids = c.pageIds.flatMap((id) => {
        const page = source.pages[id];
        if (!page) return [];
        const copy = copyPage(page);
        draft.pages[copy.id] = copy;
        pageIds.push(copy.id);
        return [copy.id];
      });
      return { chapter: c, ids };
    });

    if (into.kind === 'newChapters') {
      for (const { chapter, ids } of placed) {
        if (!ids.length) continue;
        const id = newId('chapter');
        draft.chapters.push({ ...structuredClone(chapter), id, collapsed: false, pageIds: ids });
        newChapterIds.push(id);
      }
    } else {
      const target = requireChapter(draft, into.chapterId as ChapterId);
      target.pageIds.splice(Math.min(into.index, target.pageIds.length), 0, ...pageIds);
    }
    return { pageIds, chapterIds: newChapterIds, resized: resize };
  },
});

export const fileCommands = [importProjectFile];
