import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { defineConfig } from 'tsup';

/** What esbuild says went into each output file. */
interface Metafile {
  outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }>;
}

/** Puts this project's license and those of the bundled packages beside the program. */
async function addLicenses(outDir: string, { outputs }: Metafile) {
  const folders = new Set<string>();
  for (const { inputs } of Object.values(outputs))
    for (const [file, { bytesInOutput }] of Object.entries(inputs)) {
      const folder = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file)?.[0];
      if (folder && bytesInOutput > 0) folders.add(folder);
    }
  const parts: string[] = [];
  for (const folder of [...folders].sort()) {
    const { name, version, license } = JSON.parse(await readFile(`${folder}/package.json`, 'utf8')) as Record<
      string,
      string
    >;
    const file = (await readdir(folder)).find((f) => /^licen[cs]e/i.test(f));
    const text = file ? await readFile(`${folder}/${file}`, 'utf8') : '';
    parts.push(`${name} ${version} (${license})\n\n${text.trim()}`.trim());
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(
    `${outDir}/THIRD-PARTY-LICENSES.txt`,
    `This program includes the packages below.\n\n${parts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`,
  );
  await copyFile('LICENSE', `${outDir}/LICENSE`);
}

/** The Node tools, each bundled into one file that runs without node_modules. */
const tool = (name: string) => ({
  entry: { index: `tools/${name}/src/index.ts` },
  outDir: `tools/${name}/dist`,
  format: 'esm' as const,
  platform: 'node' as const,
  target: 'node20',
  tsconfig: 'tools/tsconfig.json',
  noExternal: [/.*/],
  splitting: false,
  // The agent guide is served as an MCP resource.
  loader: { '.md': 'text' as const },
  clean: true,
  esbuildPlugins: [
    {
      name: 'licenses',
      setup(build: { onEnd(done: (result: { metafile?: Metafile }) => Promise<void>): void }) {
        build.onEnd(async ({ metafile }) => {
          if (metafile) await addLicenses(`tools/${name}/dist`, metafile);
        });
      },
    },
  ],
  // CommonJS dependencies ask for Node's modules with require().
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);",
  },
});

export default defineConfig([tool('cli'), tool('mcp-server')]);
