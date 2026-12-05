export type PersistenceStatus = 'persistent' | 'best-effort' | 'unsupported';

/** Whether the browser has promised not to evict this site's storage. */
export async function persistenceStatus(): Promise<PersistenceStatus> {
  if (!navigator.storage?.persisted) return 'unsupported';
  return (await navigator.storage.persisted()) ? 'persistent' : 'best-effort';
}

/** Asks the browser to keep storage even under pressure. Safe to call repeatedly. */
export async function requestPersistence(): Promise<PersistenceStatus> {
  if (!navigator.storage?.persist) return 'unsupported';
  return (await navigator.storage.persist()) ? 'persistent' : 'best-effort';
}

export interface StorageEstimate {
  usage: number;
  quota: number;
}

export async function storageEstimate(): Promise<StorageEstimate | null> {
  if (!navigator.storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return { usage, quota };
}
