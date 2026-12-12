/**
 * Details of a failure for a bug report. Nothing is sent anywhere: the person
 * copies the text. It counts what is in the comic but quotes none of it.
 */
import type { ChangeEvent } from '@core/commands';
import { allElementIds, type Project } from '@core/model';
import { APP_VERSION } from '@services/files';
import { toasts } from '../components/toast.svelte';

export interface ErrorReport {
  app: string;
  /** The part of the interface that failed. */
  area: string;
  error: { name: string; message: string; stack: string[] };
  time: string;
  page: string;
  browser: string;
  language: string;
  window: string;
  comic: Record<string, number> | null;
  /** Kinds of the latest changes, oldest first. */
  recent: string[];
}

const MAX_RECENT = 12;
let project: (() => Project) | null = null;
let recent: string[] = [];

/** Tells reports about the open comic; returns a function that forgets it. */
export function describeComicInReports(getProject: () => Project): () => void {
  project = getProject;
  recent = [];
  return () => {
    if (project === getProject) project = null;
  };
}

/** Remembers the kind of a change (its name in the code, never its contents). */
export function noteChange(event: Pick<ChangeEvent, 'origin' | 'commandType'>): void {
  recent = [...recent, event.commandType ?? event.origin].slice(-MAX_RECENT);
}

function comicFacts(p: Project): Record<string, number> {
  const pages = Object.values(p.pages);
  return {
    schemaVersion: p.schemaVersion,
    chapters: p.chapters.length,
    pages: pages.length,
    panels: pages.reduce((n, page) => n + page.layout.panels.length, 0),
    elements: pages.reduce((n, page) => n + allElementIds(page.elements).length, 0),
    images: Object.keys(p.assets).length,
  };
}

export function errorReport(err: unknown, area: string): ErrorReport {
  const e = err instanceof Error ? err : new Error(String(err));
  let comic: ErrorReport['comic'] = null;
  try {
    comic = project && comicFacts(project());
  } catch {
    // The comic itself may be what is broken.
  }
  return {
    app: APP_VERSION,
    area,
    error: {
      name: e.name,
      message: e.message,
      stack: (e.stack ?? '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.includes(e.message))
        .slice(0, 20),
    },
    time: new Date().toISOString(),
    // Without the address's query and the comic's id.
    page: location.hash.startsWith('#/project') ? 'editor' : 'home',
    browser: navigator.userAgent,
    language: navigator.language,
    window: `${innerWidth} × ${innerHeight} at ${devicePixelRatio}x`,
    comic,
    recent,
  };
}

export const reportText = (report: ErrorReport): string => JSON.stringify(report, null, 2);

export async function copyReport(report: ErrorReport): Promise<void> {
  try {
    await navigator.clipboard.writeText(reportText(report));
    toasts.show('Details copied. Paste them into your report.', { kind: 'success' });
  } catch {
    toasts.show('The browser did not allow copying', { kind: 'error' });
  }
}
