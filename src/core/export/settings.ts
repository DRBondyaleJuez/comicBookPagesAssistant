/** Export defaults and the presets every project starts with. */
import type { ExportFormat, ExportSettings } from '../model';

export const DEFAULT_NAME_TEMPLATE = '{project}_{pageNo}';

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  format: 'png',
  quality: 0.92,
  dpi: 300,
  includeBleed: false,
  transparent: false,
  nameTemplate: DEFAULT_NAME_TEMPLATE,
  zeroPad: true,
  chapterFolders: false,
};

/** Presets offered in every project (not stored in the document). */
export const BUILTIN_EXPORT_PRESETS: readonly { id: string; name: string; settings: ExportSettings }[] = [
  {
    id: 'builtin:web',
    name: 'Web preview',
    settings: { ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg', quality: 0.85, dpi: 150 },
  },
  {
    id: 'builtin:print',
    name: 'Print 300 DPI',
    settings: {
      ...DEFAULT_EXPORT_SETTINGS,
      format: 'png',
      dpi: 300,
      includeBleed: true,
      chapterFolders: true,
    },
  },
];

/** DPI choices offered in the export dialog. */
export const DPI_PRESETS = [
  { dpi: 72, label: '72 DPI · screen' },
  { dpi: 150, label: '150 DPI · web' },
  { dpi: 300, label: '300 DPI · print' },
  { dpi: 600, label: '600 DPI · line art' },
] as const;

export const FORMAT_EXTENSION: Record<ExportFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

/** Formats that keep transparency, and those with a quality setting. */
export const formatHasAlpha = (f: ExportFormat) => f !== 'jpeg';
export const formatHasQuality = (f: ExportFormat) => f !== 'png';
