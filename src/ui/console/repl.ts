/**
 * Runs what is typed in the console: JavaScript with `api` at hand, top-level
 * await, the value of the last expression as the result, and variables that
 * stay from one run to the next.
 */

type AsyncFn = (...args: unknown[]) => Promise<unknown>;
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => AsyncFn;

function compile(body: string): AsyncFn | null {
  try {
    // `with` lets plain names read and write the session's variables.
    return new AsyncFunction('scope', `with (scope) { return (async () => {\n${body}\n})() }`);
  } catch {
    return null;
  }
}

/** Declarations at the start of a line become assignments, so the variable outlives the run. */
const keepVariables = (code: string) =>
  code.replace(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=(?!=)/gm, '$1 =');

/** The code with its last expression returned. Throws a SyntaxError when it does not parse. */
export function prepare(source: string): AsyncFn {
  const code = keepVariables(source.trim().replace(/;+\s*$/, ''));
  const whole = compile(`return (${code}\n)`);
  if (whole) return whole;
  const lines = code.split('\n');
  for (let i = lines.length - 1; i > 0; i--) {
    const fn = compile(`${lines.slice(0, i).join('\n')}\n;return (${lines.slice(i).join('\n')}\n)`);
    if (fn) return fn;
  }
  const plain = compile(code);
  if (plain) return plain;
  // Compile once more outside the try to get the browser's message.
  return new AsyncFunction(code);
}

export class Repl {
  private readonly variables: Record<string, unknown>;
  private readonly scope: object;

  /** `log` receives what the code writes with console.log. */
  constructor(api: object, log: (values: unknown[]) => void) {
    const console = { log: (...v: unknown[]) => log(v), info: (...v: unknown[]) => log(v) };
    this.variables = { api, cbpm: api, console: { ...globalThis.console, ...console }, _: undefined };
    this.scope = new Proxy(this.variables, {
      // Every name is looked up here first, so assignments never create globals.
      has: (_t, key) => typeof key === 'string',
      get: (t, key) => {
        if (typeof key === 'symbol') return undefined;
        if (Object.hasOwn(t, key)) return t[key];
        if (key in globalThis) {
          const value = (globalThis as unknown as Record<string, unknown>)[key];
          // Functions such as setTimeout need the window as `this`; classes must stay as they are.
          return typeof value === 'function' && !value.prototype ? value.bind(globalThis) : value;
        }
        throw new ReferenceError(`${key} is not defined`);
      },
    });
  }

  async run(source: string): Promise<unknown> {
    const result = await prepare(source)(this.scope);
    this.variables._ = result;
    return result;
  }
}

/** How a value reads in the console; long ones are cut. */
export function show(value: unknown, limit = 12_000): string {
  const cut = (text: string) => (text.length > limit ? `${text.slice(0, limit)}\n…` : text);
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return cut(value);
  if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`;
  let text: string;
  try {
    // Image data would bury everything else.
    text =
      JSON.stringify(
        value,
        (_k, v: unknown) =>
          typeof v === 'string' && v.startsWith('data:') && v.length > 200 ? `${v.slice(0, 60)}…` : v,
        2,
      ) ?? String(value);
  } catch {
    text = String(value);
  }
  // Points and sizes on one line.
  text = text.replace(
    /\{\s+("\w+": -?[\d.]+(?:,\s+"\w+": -?[\d.]+){0,3})\s+\}/g,
    (_m, inner: string) => `{ ${inner.replace(/\s+/g, ' ')} }`,
  );
  return cut(text);
}
