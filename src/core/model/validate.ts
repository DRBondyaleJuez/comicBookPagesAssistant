import type { Project, ProjectSettings } from './schema';
import { liveArea } from './selectors';

export interface IntegrityIssue {
  code: string;
  message: string;
  path: string;
}

/**
 * Checks the relationships Zod cannot express: every page belongs to exactly
 * one chapter, ids are unique, edges point at existing nodes, settings leave a
 * usable live area.
 */
export function checkIntegrity(project: Project): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const seenPages = new Map<string, string>();
  const chapterIds = new Set<string>();

  for (const chapter of project.chapters) {
    if (chapterIds.has(chapter.id)) {
      issues.push({
        code: 'duplicate-chapter',
        message: `Duplicate chapter ${chapter.id}`,
        path: 'chapters',
      });
    }
    chapterIds.add(chapter.id);
    for (const pageId of chapter.pageIds) {
      const prev = seenPages.get(pageId);
      if (prev) {
        issues.push({
          code: 'page-in-two-chapters',
          message: `Page ${pageId} is listed in ${prev} and ${chapter.id}`,
          path: `chapters.${chapter.id}`,
        });
      }
      seenPages.set(pageId, chapter.id);
      if (!project.pages[pageId]) {
        issues.push({
          code: 'missing-page',
          message: `Chapter ${chapter.id} lists missing page ${pageId}`,
          path: `chapters.${chapter.id}`,
        });
      }
    }
  }

  for (const [key, page] of Object.entries(project.pages)) {
    if (key !== page.id) {
      issues.push({
        code: 'page-key-mismatch',
        message: `Page key ${key} ≠ id ${page.id}`,
        path: `pages.${key}`,
      });
    }
    if (!seenPages.has(page.id)) {
      issues.push({ code: 'orphan-page', message: `Page ${page.id} is in no chapter`, path: `pages.${key}` });
    }
    const nodeIds = new Set(page.layout.nodes.map((n) => n.id));
    const edgeIds = new Set(page.layout.edges.map((e) => e.id));
    for (const edge of page.layout.edges) {
      if (!nodeIds.has(edge.a) || !nodeIds.has(edge.b)) {
        issues.push({
          code: 'dangling-edge',
          message: `Edge ${edge.id} points at a missing node`,
          path: `pages.${key}.layout`,
        });
      }
    }
    for (const node of page.layout.nodes) {
      if (node.constraint.type === 'edge' && !edgeIds.has(node.constraint.edgeId)) {
        issues.push({
          code: 'dangling-constraint',
          message: `Node ${node.id} is pinned to missing edge ${node.constraint.edgeId}`,
          path: `pages.${key}.layout`,
        });
      }
    }
  }

  for (const [key, asset] of Object.entries(project.assets)) {
    if (key !== asset.id) {
      issues.push({
        code: 'asset-key-mismatch',
        message: `Asset key ${key} ≠ id ${asset.id}`,
        path: `assets.${key}`,
      });
    }
  }

  const live = liveArea(project.settings);
  if (live.width <= 0 || live.height <= 0) {
    issues.push({
      code: 'no-live-area',
      message: 'Padding leaves no room for panels',
      path: 'settings.padding',
    });
  }

  return issues;
}

export interface SettingsIssue {
  field: 'width' | 'height' | 'bleed' | 'padding' | 'defaultGutter' | 'dpi';
  message: string;
}

/** Friendly problems with page settings, for forms. Empty when the settings are usable. */
export function checkSettings(s: ProjectSettings): SettingsIssue[] {
  const issues: SettingsIssue[] = [];
  if (!(s.width > 0)) issues.push({ field: 'width', message: 'Width must be greater than zero.' });
  if (!(s.height > 0)) issues.push({ field: 'height', message: 'Height must be greater than zero.' });
  if (s.dpi < 36 || s.dpi > 1200)
    issues.push({ field: 'dpi', message: 'Resolution must be between 36 and 1200 DPI.' });
  if (s.bleed < 0) issues.push({ field: 'bleed', message: 'Bleed cannot be negative.' });
  const live = liveArea(s);
  if (s.width > 0 && s.padding.left + s.padding.right >= s.width) {
    issues.push({ field: 'padding', message: 'Left and right padding are wider than the page.' });
  } else if (s.height > 0 && s.padding.top + s.padding.bottom >= s.height) {
    issues.push({ field: 'padding', message: 'Top and bottom padding are taller than the page.' });
  } else if (live.width > 0 && live.height > 0 && s.defaultGutter * 3 > Math.min(live.width, live.height)) {
    issues.push({ field: 'defaultGutter', message: 'The gutter is too wide for the live area.' });
  }
  return issues;
}
