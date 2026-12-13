import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { createProject } from '@core/model';
import { APP_VERSION } from '@core/version';
import { writeCbpm } from '@services/files';

const json = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;

describe('version', () => {
  it('is the same everywhere a release writes it', () => {
    const { bumpFiles } = json('.versionrc.json') as { bumpFiles: { filename: string }[] };
    for (const { filename } of bumpFiles) expect(json(filename).version, filename).toBe(APP_VERSION);
  });

  it('is written into .cbpm files', async () => {
    const { blob } = await writeCbpm(
      createProject({ name: 'A' }),
      { kind: 'project' },
      async () => undefined,
    );
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string')) as { appVersion: string };
    expect(manifest.appVersion).toBe(json('package.json').version);
  });
});
