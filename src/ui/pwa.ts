/**
 * The installed app: service worker registration with an "update available"
 * prompt, and .cbpm files opened from the operating system (file handlers).
 */
import { registerSW } from 'virtual:pwa-register';
import { requestPersistence, type ProjectRepository } from '@services/storage';
import { toasts } from './components';
import { openCbpmFile } from './files/open';
import { router } from './router.svelte';

interface LaunchParams {
  files: readonly FileSystemFileHandle[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/** Registers the service worker (production builds only) and tells the user about updates. */
export function registerServiceWorker(): void {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
  const update = registerSW({
    onNeedRefresh() {
      toasts.show('A new version of the app is ready.', {
        action: { label: 'Reload', run: () => void update(true) },
        timeoutMs: 60_000,
      });
    },
    onOfflineReady() {
      toasts.show('The app is ready to work offline.', { kind: 'success' });
    },
  });
}

/** Opens .cbpm files the app was launched with (double-click, "Open with"). */
export function handleLaunchFiles(repo: ProjectRepository): void {
  const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer((params) => void openLaunchFiles(params.files, repo));
}

export async function openLaunchFiles(
  handles: readonly { getFile(): Promise<File> }[],
  repo: ProjectRepository,
): Promise<void> {
  let last: string | null = null;
  for (const handle of handles) {
    const project = await openCbpmFile(await handle.getFile(), repo);
    if (!project) continue;
    toasts.show(`Opened “${project.name}”`, { kind: 'success' });
    last = project.id;
  }
  if (last) {
    void requestPersistence();
    router.go({ name: 'project', id: last });
  }
}
