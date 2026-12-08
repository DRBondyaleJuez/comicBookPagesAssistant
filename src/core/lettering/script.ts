/**
 * Script import: a plain-text comic script becomes pages, panels and
 * balloons. The format is the usual one:
 *
 *   PAGE 1
 *   PANEL 1: A rooftop at night.
 *   CAPTION: Meanwhile…
 *   MAYA (WHISPER): Did you hear that?
 *   SFX: KRAK
 */
import { newBalloon } from '../balloons/defaults';
import { centroid, inscribedRect, polygonContains } from '../geometry/vec';
import { builtinTemplates, layoutHasContent } from '../layout';
import { newSfx } from '../sfx/defaults';
import type {
  BalloonElement,
  BalloonKind,
  ChapterId,
  LayoutTemplate,
  PageId,
  Point,
  Project,
  SfxElement,
} from '../model';

export type ScriptLineKind = 'dialogue' | 'caption' | 'sfx';

export interface ScriptLine {
  kind: ScriptLineKind;
  /** The balloon a dialogue or caption line becomes. */
  balloon: BalloonKind;
  speaker?: string;
  text: string;
  /** 1-based line in the script, for messages. */
  source: number;
}

export interface ScriptPanel {
  number: number;
  description: string;
  lines: ScriptLine[];
}

export interface ScriptPage {
  number: number;
  panels: ScriptPanel[];
}

export interface ScriptWarning {
  line: number;
  message: string;
}

export interface ParsedScript {
  pages: ScriptPage[];
  warnings: ScriptWarning[];
}

const MODIFIERS: [RegExp, BalloonKind][] = [
  [/whisper/i, 'whisper'],
  [/thought|think/i, 'thought'],
  [/shout|yell|scream|loud/i, 'shout'],
  [/radio|phone|tv|electronic|robot|computer|intercom|speaker/i, 'electronic'],
];

/** The balloon kind a speaker modifier such as "(WHISPER)" or "(O.S.)" asks for. */
export function balloonForModifier(modifier: string | undefined): BalloonKind {
  if (!modifier) return 'speech';
  return MODIFIERS.find(([re]) => re.test(modifier))?.[1] ?? 'speech';
}

const PAGE = /^PAGE\s+(\d+)\b[\s:.\-–—]*(.*)$/i;
const PANEL = /^PANEL\s+(\d+)\b[\s:.\-–—]*(.*)$/i;
const CAPTION = /^(CAPTION|NARRATION|NARRATOR|BOX)\b\s*(?:\(([^)]*)\))?\s*:\s*(.*)$/i;
const SFX = /^(SFX|FX|SOUND)\b\s*(?:\(([^)]*)\))?\s*:\s*(.*)$/i;
/** A speaker in capitals, an optional (modifier), then a colon. */
const DIALOGUE = /^([^:()\p{Ll}]*\p{Lu}[^:()\p{Ll}]*?)\s*(?:\(([^)]*)\))?\s*:\s*(.*)$/u;

/** Reads a script; lines it cannot place become warnings. */
export function parseScript(text: string): ParsedScript {
  const pages: ScriptPage[] = [];
  const warnings: ScriptWarning[] = [];
  let page: ScriptPage | null = null;
  let panel: ScriptPanel | null = null;
  let last: ScriptLine | null = null;

  const ensurePage = (source: number) => {
    if (!page) {
      page = { number: 1, panels: [] };
      pages.push(page);
      warnings.push({ line: source, message: 'Text before the first PAGE goes on page 1.' });
    }
    return page;
  };
  const ensurePanel = (source: number) => {
    const p = ensurePage(source);
    if (!panel) {
      panel = { number: 1, description: '', lines: [] };
      p.panels.push(panel);
    }
    return panel;
  };
  const add = (line: ScriptLine) => {
    ensurePanel(line.source).lines.push(line);
    last = line;
  };

  text.split(/\r?\n/).forEach((raw, i) => {
    const source = i + 1;
    // Balloon numbers ("1. MAYA: …") are common in scripts; the order is what matters.
    const line = raw.trim().replace(/^\d+[.)]\s+(?=\S)/, '');
    if (!line || line.startsWith('#') || line.startsWith('//')) {
      last = null;
      return;
    }
    let m: RegExpMatchArray | null;
    if ((m = PAGE.exec(line))) {
      page = { number: Number(m[1]), panels: [] };
      pages.push(page);
      panel = null;
      last = null;
    } else if ((m = PANEL.exec(line))) {
      const p = ensurePage(source);
      const number = Number(m[1]);
      panel = p.panels.find((x) => x.number === number) ?? null;
      if (!panel) {
        panel = { number, description: '', lines: [] };
        p.panels.push(panel);
      }
      panel.description = [panel.description, m[2]!.trim()].filter(Boolean).join(' ');
      last = null;
    } else if ((m = CAPTION.exec(line))) {
      const narration = /^narrat/i.test(m[1]!);
      add({
        kind: 'caption',
        balloon: narration ? 'narration' : 'caption',
        ...(m[2] ? { speaker: m[2].trim() } : {}),
        text: m[3]!.trim(),
        source,
      });
    } else if ((m = SFX.exec(line))) {
      add({ kind: 'sfx', balloon: 'speech', text: m[3]!.trim(), source });
    } else if ((m = DIALOGUE.exec(line))) {
      add({
        kind: 'dialogue',
        balloon: balloonForModifier(m[2]),
        speaker: m[1]!.trim(),
        text: m[3]!.trim(),
        source,
      });
    } else if (last) {
      // A line that carries on the one above.
      last.text = `${last.text} ${line}`.trim();
    } else if (panel) {
      const current: ScriptPanel = panel;
      current.description = [current.description, line].filter(Boolean).join(' ');
    } else {
      warnings.push({ line: source, message: `Not understood: "${line.slice(0, 40)}"` });
    }
  });

  for (const p of pages) p.panels.sort((a, b) => a.number - b.number);
  for (const p of pages)
    for (const pn of p.panels)
      for (const l of pn.lines)
        if (!l.text) warnings.push({ line: l.source, message: 'Empty line of dialogue.' });
  return { pages, warnings };
}

/** The panels a script page needs: its highest panel number. */
export function panelsNeeded(page: ScriptPage): number {
  return Math.max(1, page.panels.length, ...page.panels.map((p) => p.number));
}

/** The built-in template for a panel count: the smallest one with enough panels, grids first. */
export function templateForPanels(count: number): LayoutTemplate {
  const all = builtinTemplates();
  const rank = (t: LayoutTemplate) => (t.category === 'grid' ? 0 : t.category === 'splash' ? 1 : 2);
  const enough = all
    .filter((t) => t.layout.panels.length >= count)
    .sort((a, b) => a.layout.panels.length - b.layout.panels.length || rank(a) - rank(b));
  return enough[0] ?? all.reduce((a, b) => (b.layout.panels.length > a.layout.panels.length ? b : a));
}

export interface PlannedPage {
  /** The script's page number. */
  number: number;
  /** The page it goes on, or null for a new page. */
  pageId: PageId | null;
  /** The page's current panel count (1 for a new page). */
  panels: number;
  needed: number;
  /** Template applied first because the page has too few panels. */
  template: { id: string; name: string; panels: number } | null;
  /** The page has dividers, images or notes that the template replaces. */
  replacesContent: boolean;
  balloons: number;
  captions: number;
  sfx: number;
  /** Balloons and text already on the page (kept). */
  existingLettering: number;
}

export interface ScriptPlan {
  pages: PlannedPage[];
  newPages: number;
  warnings: ScriptWarning[];
}

export interface ScriptTarget {
  chapterId: ChapterId;
  /** The page script page 1 goes on; default the chapter's first page. */
  startPageId?: PageId;
}

/** What importing a script would do, page by page (for the preview, and followed by the import). */
export function planScript(project: Project, script: ParsedScript, target: ScriptTarget): ScriptPlan {
  const chapter = project.chapters.find((c) => c.id === target.chapterId);
  const warnings = [...script.warnings];
  const ids = chapter?.pageIds ?? [];
  const start = Math.max(0, target.startPageId ? ids.indexOf(target.startPageId) : 0);
  const pages = script.pages.map((sp, i): PlannedPage => {
    const pageId = ids[start + i] ?? null;
    const page = pageId ? project.pages[pageId] : undefined;
    const panels = page ? page.layout.panels.length : 1;
    const needed = panelsNeeded(sp);
    const template = needed > panels ? templateForPanels(needed) : null;
    if (template && template.layout.panels.length < needed) {
      warnings.push({
        line: sp.panels[0]?.lines[0]?.source ?? 0,
        message: `Page ${sp.number} needs ${needed} panels; panels after ${template.layout.panels.length} share the last one.`,
      });
    }
    const lines = sp.panels.flatMap((p) => p.lines);
    return {
      number: sp.number,
      pageId,
      panels,
      needed,
      template: template
        ? { id: template.id, name: template.name, panels: template.layout.panels.length }
        : null,
      replacesContent: !!template && !!page && layoutHasContent(page.layout),
      balloons: lines.filter((l) => l.kind === 'dialogue').length,
      captions: lines.filter((l) => l.kind === 'caption').length,
      sfx: lines.filter((l) => l.kind === 'sfx').length,
      existingLettering: page
        ? page.elements.filter((e) => e.type === 'balloon' || e.type === 'text').length
        : 0,
    };
  });
  return { pages, newPages: pages.filter((p) => !p.pageId).length, warnings };
}

const INSET = 3;

/**
 * Balloons, captions and SFX for one panel's lines, placed inside its box in
 * reading order: captions stacked in the top corner on the reading side,
 * dialogue stepping down and across the panel, sound effects low in it.
 */
export function placeScriptLines(
  project: Pick<Project, 'textStyles' | 'balloonStyles' | 'containmentDefaults'>,
  polygon: readonly Point[],
  lines: readonly ScriptLine[],
  direction: 'ltr' | 'rtl',
): (BalloonElement | SfxElement)[] {
  // Lay out in the biggest rectangle that fits: on a diagonal panel the
  // bounding box would reach into the neighbouring panel.
  const box = inscribedRect(polygon);
  const out: (BalloonElement | SfxElement)[] = [];
  const rtl = direction === 'rtl';
  const left = box.x + INSET;
  const right = box.x + box.width - INSET;
  const bottom = box.y + box.height - INSET;
  const clampX = (x: number, width: number) => Math.max(left, Math.min(x, right - width));
  let y = box.y + INSET;

  for (const l of lines.filter((l) => l.kind === 'caption')) {
    const b = newBalloon(project, l.balloon, { x: 0, y: 0 }, l.text);
    b.x = rtl ? clampX(right - b.width, b.width) : clampX(left, b.width);
    b.y = y;
    if (l.speaker) b.speaker = l.speaker;
    y += b.height + 2;
    out.push(b);
  }

  const dialogue = lines.filter((l) => l.kind === 'dialogue');
  dialogue.forEach((l, j) => {
    const t = dialogue.length > 1 ? j / (dialogue.length - 1) : 0.5;
    const across = rtl ? 1 - t : t;
    const cx = box.x + box.width * (0.3 + 0.4 * across);
    const b = newBalloon(project, l.balloon, { x: cx, y: 0 }, l.text);
    b.x = clampX(cx - b.width / 2, b.width);
    b.y = y + 1;
    if (l.speaker) b.speaker = l.speaker;
    const tipX = b.x + b.width / 2 + (rtl ? 6 : -6);
    const tip = { x: tipX, y: Math.min(b.y + b.height + 12, Math.max(b.y + b.height + 2, bottom)) };
    b.tails = b.tails.map((tail, i) => (i === 0 ? { ...tail, tip } : tail));
    y = b.y + b.height + 3;
    out.push(b);
  });

  for (const l of lines.filter((l) => l.kind === 'sfx')) {
    const height = Math.min(16, box.height * 0.3);
    const s = newSfx({ x: box.x + box.width / 2, y: box.y + box.height * 0.72 }, l.text || 'BOOM!', height);
    const maxWidth = box.width * 0.8;
    if (s.width > maxWidth) {
      const k = maxWidth / s.width;
      s.x += (s.width - maxWidth) / 2;
      s.y += (s.height - s.height * k) / 2;
      s.width = maxWidth;
      s.height *= k;
    }
    out.push(s);
  }
  for (const e of out) fitInside(e, polygon);
  return out;
}

/**
 * Panels that are not rectangles (diagonal splits, insets) leave parts of
 * their bounding box outside them. Slide an item toward the panel's middle
 * until it is inside, or at least its center is (what reading order uses).
 */
function fitInside(e: BalloonElement | SfxElement, polygon: readonly Point[]): void {
  const middle = centroid(polygon);
  const at = (t: number): Point => ({
    x: e.x + (middle.x - e.x - e.width / 2) * t,
    y: e.y + (middle.y - e.y - e.height / 2) * t,
  });
  const corners = (o: Point): Point[] => [
    o,
    { x: o.x + e.width, y: o.y },
    { x: o.x + e.width, y: o.y + e.height },
    { x: o.x, y: o.y + e.height },
  ];
  const fits = (t: number) => corners(at(t)).every((c) => polygonContains(polygon, c));
  const centered = (t: number) => {
    const o = at(t);
    return polygonContains(polygon, { x: o.x + e.width / 2, y: o.y + e.height / 2 });
  };
  const test = fits(1) ? fits : centered;
  if (test(0)) return;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (test(mid)) hi = mid;
    else lo = mid;
  }
  const o = at(hi);
  const dx = o.x - e.x;
  const dy = o.y - e.y;
  e.x = o.x;
  e.y = o.y;
  if (e.type === 'balloon') {
    e.tails = e.tails.map((tail) => {
      const tip = { x: tail.tip.x + dx, y: tail.tip.y + dy };
      return {
        ...tail,
        tip: polygonContains(polygon, tip) ? tip : { x: (tip.x + middle.x) / 2, y: (tip.y + middle.y) / 2 },
      };
    });
  }
}
