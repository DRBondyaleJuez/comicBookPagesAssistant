/**
 * Failures outside drawing, in a click handler or a background task: the app
 * keeps running, so a message offers the details instead of a fallback view.
 */
import { toasts } from '../components/toast.svelte';
import { copyReport, errorReport } from './report';

/** At most one message in this time, as one fault often repeats with every mouse move. */
const QUIET_MS = 10_000;

/** Reported elsewhere, or not a failure: stopped tasks, and calls that fail in the caller's own script. */
const EXPECTED = new Set(['AbortError', 'ApiError', 'CommandError', 'QuotaExceededError']);

export function installErrorMessages(): void {
  let last = -Infinity;
  const show = (err: unknown) => {
    const name = (err as { name?: unknown } | null)?.name;
    if (!err || EXPECTED.has(String(name)) || performance.now() - last < QUIET_MS) return;
    last = performance.now();
    const report = errorReport(err, 'background');
    toasts.show('Something went wrong. You can go on working.', {
      kind: 'error',
      action: { label: 'Copy details', run: () => void copyReport(report) },
    });
  };
  // Layout notices ("ResizeObserver loop…") come without an error object and are skipped.
  window.addEventListener('error', (e) => show(e.error));
  window.addEventListener('unhandledrejection', (e) => show(e.reason));
}
