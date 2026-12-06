import type { LayoutTemplate, TemplateId } from '@core/model';
import { TemplateLibrary } from '@services/templates';

/** Svelte adapter over the global template library and favorites. */
export class TemplateLibraryStore {
  favorites = $state<TemplateId[]>([]);
  library = $state<LayoutTemplate[]>([]);
  loaded = $state(false);
  private loading: Promise<void> | null = null;

  constructor(private readonly backend: TemplateLibrary = new TemplateLibrary()) {}

  load(): Promise<void> {
    this.loading ??= (async () => {
      try {
        const [favorites, library] = await Promise.all([this.backend.favorites(), this.backend.templates()]);
        this.favorites = favorites;
        this.library = library;
      } catch {
        // No IndexedDB (private mode, tests): the library just stays empty.
      }
      this.loaded = true;
    })();
    return this.loading;
  }

  isFavorite(id: TemplateId): boolean {
    return this.favorites.includes(id);
  }

  toggleFavorite(id: TemplateId) {
    this.favorites = this.isFavorite(id) ? this.favorites.filter((f) => f !== id) : [...this.favorites, id];
    void this.backend.setFavorites($state.snapshot(this.favorites) as TemplateId[]).catch(() => {});
  }

  add(template: LayoutTemplate) {
    this.library = [...this.library.filter((t) => t.id !== template.id), template];
    void this.save();
  }

  remove(id: TemplateId) {
    this.library = this.library.filter((t) => t.id !== id);
    void this.save();
  }

  private save() {
    return this.backend.setTemplates($state.snapshot(this.library) as LayoutTemplate[]).catch(() => {});
  }
}

let shared: TemplateLibraryStore | null = null;

/** The app-wide template library store. */
export function getTemplateLibrary(): TemplateLibraryStore {
  shared ??= new TemplateLibraryStore();
  return shared;
}
