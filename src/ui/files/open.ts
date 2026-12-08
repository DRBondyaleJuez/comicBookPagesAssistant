/** Opening .cbpm files from the UI: picking, reading and reporting errors. */
import { CBPM_EXTENSION } from '@core/files';
import { CbpmError, openCbpmAsProject, readCbpm, type CbpmContents } from '@services/files';
import { AssetService, getDatabase, type ProjectRepository } from '@services/storage';
import type { Project } from '@core/model';
import { toasts } from '../components';

/** Asks the user for a .cbpm file; null if cancelled. */
export function pickCbpmFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `.${CBPM_EXTENSION}`;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(input.files?.[0] ?? null);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve(null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** Reads a file (judged by its contents, not its name), or shows why it cannot be opened and returns null. */
export async function readCbpmOrToast(file: File): Promise<CbpmContents | null> {
  try {
    return await readCbpm(file);
  } catch (err) {
    const message = err instanceof CbpmError ? err.message : 'This file could not be opened.';
    toasts.show(`${file.name}: ${message}`, { kind: 'error' });
    return null;
  }
}

/** Opens a file in the "Import pages" dialog of the editor. */
export async function openCbpmForImport(
  file: File,
  editor: { importFile: CbpmContents | null },
): Promise<void> {
  const contents = await readCbpmOrToast(file);
  if (contents) editor.importFile = contents;
}

/** Adds a file to the library as its own project. */
export async function openCbpmFile(file: File, repo: ProjectRepository): Promise<Project | null> {
  const contents = await readCbpmOrToast(file);
  if (!contents) return null;
  try {
    return await openCbpmAsProject(contents, repo, new AssetService(getDatabase()));
  } catch (err) {
    toasts.show(err instanceof Error ? err.message : 'Could not open the file', { kind: 'error' });
    return null;
  }
}
