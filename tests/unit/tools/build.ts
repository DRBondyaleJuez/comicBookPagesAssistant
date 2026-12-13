import { join } from 'node:path';
import { build } from 'tsup';
import configs from '../../../tsup.config';

/** Bundles a tool into `dir`, as `npm run build:tools` does, and returns the program's path. */
export async function buildTool(name: string, dir: string): Promise<string> {
  const config = (configs as { outDir: string }[]).find((c) => c.outDir === `tools/${name}/dist`);
  if (!config) throw new Error(`tsup.config.ts does not build ${name}`);
  await build({ ...config, outDir: join(dir, 'dist'), config: false, silent: true });
  return join(dir, 'dist', 'index.js');
}
