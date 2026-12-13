/** Noticing when the browser has no room left for this site. */

/** Whether an error, or what caused it, is the browser refusing to store more. */
export function isQuotaError(err: unknown): boolean {
  let at = err;
  for (let depth = 0; at && typeof at === 'object' && depth < 5; depth++) {
    // Dexie wraps the browser's error, sometimes keeping only its text.
    const e = at as { name?: unknown; message?: unknown; inner?: unknown; cause?: unknown };
    if (`${String(e.name)} ${String(e.message)}`.match(/QuotaExceeded|QUOTA_REACHED/)) return true;
    at = e.inner ?? e.cause;
  }
  return false;
}

const listeners = new Set<() => void>();

/** Calls back whenever something could not be stored for lack of room. */
export function onStorageFull(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Passes a write through, telling the listeners if it failed for lack of room. */
export async function watchQuota<T>(write: PromiseLike<T>): Promise<T> {
  try {
    return await write;
  } catch (err) {
    if (isQuotaError(err)) for (const listener of listeners) listener();
    throw err;
  }
}
