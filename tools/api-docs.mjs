// Writes the generated part of docs/agent: the method reference and the JSON
// Schemas of the API and the document. Runs before every build.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const { module } = await runnerImport(`${root}src/core/api/docs.ts`, {
  root,
  configFile: false,
  logLevel: 'error',
});
await mkdir(`${root}docs/agent`, { recursive: true });
for (const [name, text] of Object.entries(module.apiDocs())) {
  await writeFile(`${root}docs/agent/${name}`, text);
}
