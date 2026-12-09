const KEY = 'cbpm.palette.recent';
const MAX = 8;

/** Action ids run from the palette, most recent first. */
export function recentActions(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function pushRecent(id: string) {
  const list = [id, ...recentActions().filter((x) => x !== id)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Private mode: no history.
  }
}
