/** A wrong command line: shown with a pointer to the help, without a stack. */
export class UsageError extends Error {}

export interface Args {
  /** Arguments without a dash, in order. */
  rest: string[];
  options: Record<string, string | true>;
}

/** Splits arguments into words and --options. `flags` take no value; `short` maps -o to output. */
export function parseArgs(
  argv: readonly string[],
  {
    flags = [],
    values = [],
    short = {},
  }: { flags?: string[]; values?: string[]; short?: Record<string, string> },
): Args {
  const out: Args = { rest: [], options: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--') {
      out.rest.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('-') || arg === '-') {
      out.rest.push(arg);
      continue;
    }
    const [head, ...tail] = arg.replace(/^--?/, '').split('=');
    const name = arg.startsWith('--') ? head! : (short[head!] ?? head!);
    if (flags.includes(name) && !tail.length) out.options[name] = true;
    else if (values.includes(name)) {
      const value = tail.length ? tail.join('=') : argv[++i];
      if (value === undefined) throw new UsageError(`${arg} needs a value`);
      out.options[name] = value;
    } else throw new UsageError(`Unknown option ${arg}`);
  }
  return out;
}
