import { z } from 'zod';
import { LayoutTemplateSchema, TemplateIdSchema, type LayoutTemplate, type TemplateId } from '@core/model';
import { getDatabase, type CbpmDatabase } from '../storage/db';

const FAVORITES_KEY = 'templates.favorites';
const LIBRARY_KEY = 'templates.library';

/**
 * The user's own template library and favorites, shared by every project and
 * kept in the IndexedDB settings table.
 */
export class TemplateLibrary {
  constructor(private readonly db: CbpmDatabase = getDatabase()) {}

  async favorites(): Promise<TemplateId[]> {
    const row = await this.db.settings.get(FAVORITES_KEY);
    const parsed = z.array(TemplateIdSchema).safeParse(row?.value);
    return parsed.success ? parsed.data : [];
  }

  async setFavorites(ids: readonly TemplateId[]): Promise<void> {
    await this.db.settings.put({ key: FAVORITES_KEY, value: [...ids] });
  }

  /** Saved templates; entries that no longer parse are skipped. */
  async templates(): Promise<LayoutTemplate[]> {
    const row = await this.db.settings.get(LIBRARY_KEY);
    if (!Array.isArray(row?.value)) return [];
    return row.value.flatMap((t) => {
      const parsed = LayoutTemplateSchema.safeParse(t);
      return parsed.success ? [parsed.data] : [];
    });
  }

  async setTemplates(list: readonly LayoutTemplate[]): Promise<void> {
    await this.db.settings.put({ key: LIBRARY_KEY, value: JSON.parse(JSON.stringify(list)) });
  }
}
