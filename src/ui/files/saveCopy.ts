import { safeFileName } from '@core/export';
import { CBPM_EXTENSION } from '@core/files';
import type { Project } from '@core/model';
import { downloadBlob } from '@services/export';
import { writeCbpm } from '@services/files';
import { AssetService, getDatabase } from '@services/storage';
import { toasts } from '../components/toast.svelte';

/** Downloads the whole comic as a .cbpm file at once, without writing to the browser's storage. */
export async function saveCopy(project: Project): Promise<boolean> {
  const assets = new AssetService(getDatabase());
  try {
    const { blob, missing } = await writeCbpm(project, { kind: 'project' }, (hash) => assets.getBlob(hash));
    const name = `${safeFileName(project.name, 'comic')}.${CBPM_EXTENSION}`;
    downloadBlob(blob, name);
    toasts.show(`Saved ${name}`, { kind: 'success' });
    if (missing.length) {
      toasts.show(`${missing.length} image${missing.length === 1 ? ' was' : 's were'} missing and left out`, {
        kind: 'warning',
      });
    }
    return true;
  } catch {
    toasts.show('The file could not be saved', { kind: 'error' });
    return false;
  }
}
