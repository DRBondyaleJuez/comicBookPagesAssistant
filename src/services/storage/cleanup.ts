/**
 * Deleting stored files (images and fonts) that nothing uses any more. Files
 * are shared between comics, and undo can bring removed ones back, so this
 * only runs while no tab has a comic open.
 */
import type { CbpmDatabase } from './db';

const LOCK = 'cbpm-files';

/** Files are stored before the comic that uses them is saved, so new ones are left alone. */
const MIN_AGE_MS = 60 * 60 * 1000;

/** Keeps every stored file until the returned function is called. Held while a comic is open. */
export function holdFiles(): () => void {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  void globalThis.navigator?.locks?.request(LOCK, { mode: 'shared' }, () => held).catch(() => {});
  return release;
}

export interface CleanupResult {
  files: number;
}

/**
 * Deletes the files no comic, unsaved copy, saved version or setting (such as
 * the template library) mentions. File names are SHA-256 hashes, so any
 * mention is found in the text of a record, wherever it is.
 */
export async function deleteUnusedFiles(
  db: CbpmDatabase,
  { minAgeMs = MIN_AGE_MS, now = Date.now() }: { minAgeMs?: number; now?: number } = {},
): Promise<CleanupResult> {
  const tables = ['projects', 'pending', 'snapshots', 'settings'].map((name) => db.table(name));
  return db.transaction('rw', [...tables, db.assets, db.thumbnails], async () => {
    const cutoff = new Date(now - minAgeMs).toISOString();
    const unused = new Set(await db.assets.where('createdAt').belowOrEqual(cutoff).primaryKeys());
    for (const table of tables) {
      if (!unused.size) break;
      await table.each((record: unknown) => {
        for (const [hash] of JSON.stringify(record).matchAll(/[0-9a-f]{64}/g)) unused.delete(hash);
      });
    }
    const hashes = [...unused];
    await db.assets.bulkDelete(hashes);
    await db.thumbnails.bulkDelete(hashes);
    return { files: hashes.length };
  });
}

/** Runs `deleteUnusedFiles` unless a comic is open somewhere (or the browser cannot tell). */
export async function cleanUpFiles(db: CbpmDatabase): Promise<CleanupResult | null> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return null;
  return locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? deleteUnusedFiles(db) : null));
}
