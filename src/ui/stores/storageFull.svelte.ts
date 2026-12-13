import { onStorageFull } from '@services/storage';

/** Set when something could not be stored because the browser has no room left. */
class StorageFull {
  full = $state(false);

  constructor() {
    onStorageFull(() => (this.full = true));
  }
}

export const storageFull = new StorageFull();
