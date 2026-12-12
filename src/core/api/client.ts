/** Runs API methods against a host: checks input, loads images, and makes each change one undo step. */
import { z } from 'zod';
import { addAssets, type Transaction } from '../commands';
import { newId, type AssetId, type Project } from '../model';
import { ApiError, toApiError } from './errors';
import { isAssetId } from './fields';
import { METHODS, METHOD_NAMES, type MethodName, type Methods } from './methods';
import { requireStore } from './methods/app';
import { describeMethod, isMethod, type MethodDescription } from './schema';
import type { ActionContext, AnyMethod, ApiHost, StoredImage } from './types';

/** One step of a batch. Later steps can use its result through the name in `as`. */
export interface BatchStep {
  method: string;
  input?: unknown;
  as?: string;
}

export const BatchStepSchema = z.strictObject({
  method: z.string().describe('The name of a method that changes the document.'),
  input: z.unknown().optional(),
  as: z
    .string()
    .regex(/^[A-Za-z_]\w*$/)
    .optional()
    .describe('A name for this step’s result: "$name.path" in a later input is replaced by that value.'),
});

type InputOf<K extends MethodName> = z.input<Methods[K]['input']>;
type ResultOf<K extends MethodName> = Awaited<ReturnType<Methods[K]['run']>> &
  (Methods[K] extends { report?: (...args: never[]) => infer E } ? E : unknown);

/** Methods that take nothing, or only optional fields, can be called without an argument. */
type Args<K extends MethodName> =
  Record<never, never> extends InputOf<K> ? [input?: InputOf<K>] : [input: InputOf<K>];

export type ApiMethods = { [K in MethodName]: (...args: Args<K>) => Promise<ResultOf<K>> };

export interface ApiBase {
  /** Calls a method by name with unchecked input, as remote callers do. */
  call(method: string, input?: unknown): Promise<unknown>;
  /** Runs several changes as one undo step: all of them or, if one fails, none. */
  batch(steps: readonly BatchStep[], label?: string): Promise<unknown[]>;
  /** Every method in one line each, or one method with the JSON Schema of its input. */
  help(method?: string): MethodDescription | Record<string, string>;
}
export type Api = ApiMethods & ApiBase;

/** A copy with no ties to the store (values inside a change stop working when it ends). */
const plain = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

function parse(name: string, method: AnyMethod, input: unknown): unknown {
  const parsed = (method.input as z.ZodType).safeParse(input ?? {});
  if (!parsed.success) throw toApiError(parsed.error, name);
  return parsed.data;
}

/** Replaces "$name.path.0.to" strings with values from earlier steps. */
function fillIn(value: unknown, results: ReadonlyMap<string, unknown>): unknown {
  if (typeof value === 'string') {
    const m = /^\$([A-Za-z_]\w*)((?:\.\w+)*)$/.exec(value);
    if (!m || !results.has(m[1]!)) return value;
    let at: unknown = results.get(m[1]!);
    for (const key of m[2]!.split('.').slice(1)) at = (at as Record<string, unknown> | undefined)?.[key];
    if (at === undefined) {
      throw new ApiError('bad-reference', `${value} points at nothing`, 'Check the earlier step’s result.');
    }
    return at;
  }
  if (Array.isArray(value)) return value.map((v) => fillIn(v, results));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillIn(v, results)]));
  }
  return value;
}

export interface ImageSlot {
  holder: Record<string, unknown>;
  key: string;
  source: string;
}

/** The images in a call's input, at paths such as "image" or "rows.*.image". */
export function imageSlots(paths: readonly string[], input: unknown): ImageSlot[] {
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
  return paths.flatMap((path) => {
    const keys = path.split('.');
    const last = keys.pop()!;
    let at = [input];
    for (const key of keys) {
      at = at.flatMap((v) => (!isObject(v) ? [] : key === '*' ? Object.values(v) : [v[key]]));
    }
    return at.flatMap((holder) => {
      const source = isObject(holder) ? holder[last] : undefined;
      return typeof source === 'string' ? [{ holder: holder as ImageSlot['holder'], key: last, source }] : [];
    });
  });
}

type Images = Map<string, StoredImage>;

/** Stores the images a call brings along; the document changes only later, in the undo step. */
async function loadImages(host: ApiHost, method: AnyMethod, input: unknown, images: Images) {
  if (method.kind !== 'action' || !input || typeof input !== 'object') return;
  const name = (input as { name?: unknown }).name;
  for (const { source } of imageSlots(method.images ?? [], input)) {
    if (images.has(source) || isAssetId(source) || source.startsWith('$')) continue;
    if (!host.storeImage) throw new ApiError('unavailable', 'Images cannot be added here');
    try {
      images.set(source, await host.storeImage(source, typeof name === 'string' ? name : undefined));
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(
        'bad-image',
        `The image could not be read: ${err instanceof Error ? err.message : String(err)}`,
        'Use a PNG, JPG, WebP, GIF or SVG. A web address must allow being read from other sites.',
      );
    }
  }
}

function actionContext(tx: Transaction, images: Images): ActionContext {
  return {
    tx,
    get project() {
      return tx.project as Project;
    },
    image(source, name) {
      const assets = tx.project.assets;
      if (isAssetId(source)) {
        if (assets[source as AssetId]) return source as AssetId;
        throw new ApiError('not-found', `Image ${source} does not exist`, 'listAssets shows them all.');
      }
      const stored = images.get(source);
      if (!stored) throw new ApiError('bad-image', 'The image could not be read');
      const known = Object.values(assets).find((a) => a.hash === stored.hash);
      if (known) return known.id;
      const { hash, mime, bytes, width, height, hasAlpha } = stored;
      const id = newId('asset');
      const asset = { hash, mime, bytes, width, height, hasAlpha, name: name ?? stored.name };
      tx.run(addAssets, { assets: [{ ...asset, id, createdAt: new Date().toISOString() }] });
      return id;
    },
  };
}

export function createApi(host: ApiHost): Api {
  async function call(name: string, rawInput?: unknown): Promise<unknown> {
    try {
      if (!isMethod(name)) return describeMethod(name);
      const method = METHODS[name] as AnyMethod;
      const input = parse(name, method, rawInput);
      if (method.kind === 'app') return plain(await method.run({ host, store: host.store() }, input));
      if (method.kind === 'query') {
        const store = requireStore(host.store());
        return plain(await method.run({ host, store, project: store.project }, input));
      }
      requireStore(host.store());
      const images: Images = new Map();
      await loadImages(host, method, input, images);
      await host.fontsReady?.();
      const store = requireStore(host.store());
      const label = typeof method.label === 'function' ? method.label(input) : method.label;
      const result = store.transaction(label, (tx) => plain(method.run(actionContext(tx, images), input)), {
        source: host.source,
      });
      return { ...result, ...plain(method.report?.(store.project, result)) };
    } catch (err) {
      throw toApiError(err, name);
    }
  }

  async function batch(steps: readonly BatchStep[], label?: string): Promise<unknown[]> {
    let at = 0;
    try {
      const list = z.array(BatchStepSchema).min(1).parse(steps);
      const images: Images = new Map();
      for (const [i, step] of list.entries()) {
        at = i;
        if (!isMethod(step.method)) describeMethod(step.method);
        const method = METHODS[step.method as MethodName] as AnyMethod;
        if (method.kind !== 'action') {
          throw new ApiError(
            'not-an-action',
            `${step.method} does not change the document`,
            'Call it on its own.',
          );
        }
        await loadImages(host, method, step.input, images);
      }
      await host.fontsReady?.();
      const store = requireStore(host.store());
      const results = store.transaction(
        label ?? `Run ${list.length} actions`,
        (tx) => {
          const named = new Map<string, unknown>();
          const ctx = actionContext(tx, images);
          return list.map((step, i) => {
            at = i;
            const method = METHODS[step.method as MethodName] as AnyMethod;
            const result = plain(
              method.run(ctx as never, parse(step.method, method, fillIn(step.input, named))),
            );
            if (step.as) named.set(step.as, result);
            return result as unknown;
          });
        },
        { source: host.source },
      );
      return results;
    } catch (err) {
      const e = toApiError(err, steps[at]?.method);
      if (steps.length < 2) throw e;
      throw new ApiError(e.code, `Step ${at + 1} (${steps[at]?.method}): ${e.message}`, e.hint);
    }
  }

  const methods = Object.fromEntries(
    METHOD_NAMES.map((name) => [name, (input?: unknown) => call(name, input)]),
  ) as unknown as ApiMethods;
  return {
    ...methods,
    call,
    batch,
    help: (method) =>
      method === undefined
        ? Object.fromEntries(METHOD_NAMES.map((n) => [n, METHODS[n].summary]))
        : describeMethod(method),
  };
}
