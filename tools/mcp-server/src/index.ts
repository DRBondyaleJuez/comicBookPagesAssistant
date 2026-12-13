import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { APP_VERSION } from '@core/version';
import { UsageError, parseArgs } from '../../shared/args';
import { Bridge } from './bridge';
import { ComicServer } from './server';

const HELP = `MCP server for Comic Book Panel Manager. An MCP client starts it; it talks over standard input and output.

  comic-panels-mcp [options]        (or: node tools/mcp-server/dist/index.js [options])

  --file <path>     Open a .cbpm file right away (file mode)
  --port <n>        The port the app connects to (default: the first free one from 17870 to 17874)
  --origin <url>    Also accept the app from this site, such as https://comics.example.com
                    (several can be separated with commas)
  --assistant       Serve the app's own assistant instead of an MCP client. It talks to the
                    Claude API with the sign-in of this computer`;

// Standard output belongs to the MCP connection: everything else goes to standard error.
const log = (text: string) => process.stderr.write(`${text}\n`);

async function start() {
  const { options } = parseArgs(process.argv.slice(2), {
    flags: ['help', 'assistant'],
    values: ['file', 'port', 'origin'],
    short: { h: 'help' },
  });
  if (options.help) {
    log(HELP);
    return;
  }
  const port = options.port === undefined ? null : Number(options.port);
  if (port !== null && (!Number.isInteger(port) || port < 0 || port > 65535)) {
    throw new UsageError('--port must be a number from 0 to 65535');
  }
  const sockets = {
    ...(port !== null ? { ports: [port] } : {}),
    origins: typeof options.origin === 'string' ? options.origin.split(',').map((o) => o.trim()) : [],
  };
  if (options.assistant) {
    // Loaded only here: an MCP session has no use for the Claude SDK.
    const { runAssistant } = await import('./assistant');
    await runAssistant(sockets, log);
    return;
  }
  const bridge = new Bridge(sockets);
  const comics = new ComicServer(bridge, APP_VERSION);
  if (typeof options.file === 'string') await comics.openFile(options.file);

  const listening = await bridge.start();
  log(listening ? `Waiting for the app on port ${listening}` : 'No port is free: only files can be opened');

  const stop = () => {
    bridge.close();
    process.exit(0);
  };
  comics.server.onclose = stop;
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.stdin.on('end', stop);
  await comics.server.connect(new StdioServerTransport());
}

start().catch((err: unknown) => {
  log(
    err instanceof UsageError
      ? `${err.message}\n\n${HELP}`
      : err instanceof Error
        ? err.message
        : String(err),
  );
  process.exit(1);
});
