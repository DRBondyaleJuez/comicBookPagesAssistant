/**
 * The .cbpm file: a ZIP with manifest.json, project.json (a whole project, or
 * one holding only the exported chapters or pages), assets/<hash>.<ext> for
 * images and fonts/<hash>.<ext> for uploaded fonts.
 */
import { z } from 'zod';

export const CBPM_FORMAT = 'cbpm';
/** Version of the container layout (the document inside has its own schema version). */
export const CBPM_FORMAT_VERSION = 1;
export const CBPM_EXTENSION = 'cbpm';
export const CBPM_MIME = 'application/x-cbpm+zip';

export const CbpmScopeSchema = z.enum(['project', 'chapters', 'pages']);
export type CbpmScope = z.infer<typeof CbpmScopeSchema>;

export const CbpmManifestSchema = z.object({
  format: z.literal(CBPM_FORMAT),
  formatVersion: z.number().int().positive(),
  appVersion: z.string(),
  schemaVersion: z.number().int().nonnegative(),
  scope: CbpmScopeSchema,
  created: z.string(),
  name: z.string(),
  pageCount: z.number().int().nonnegative(),
  /** Files in the archive besides the manifest and project, by hash. */
  files: z.array(z.object({ hash: z.string(), path: z.string(), mime: z.string(), bytes: z.number().int() })),
});
export type CbpmManifest = z.infer<typeof CbpmManifestSchema>;

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
  'font/woff': 'woff',
  'font/woff2': 'woff2',
};

/** Path of a stored file inside the archive. */
export function archivePath(kind: 'asset' | 'font', hash: string, mime: string): string {
  return `${kind === 'font' ? 'fonts' : 'assets'}/${hash}.${EXT[mime] ?? 'bin'}`;
}
