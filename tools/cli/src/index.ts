import { text } from 'node:stream/consumers';
import { main } from './main';

process.exitCode = await main(process.argv.slice(2), {
  out: (t) => process.stdout.write(`${t}\n`),
  err: (t) => process.stderr.write(`${t}\n`),
  stdin: () => text(process.stdin),
  cwd: process.cwd(),
});
