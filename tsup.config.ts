import { defineConfig } from 'tsup';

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
  // CommonJS dependencies ask for Node's modules with require().
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);",
  },
});

export default defineConfig([tool('cli'), tool('mcp-server')]);
