/** JSON Schema of the API and the document, for tools that are not written in TypeScript. */
import { z } from 'zod';
import { CURRENT_SCHEMA_VERSION, ProjectSchema } from '../model';
import { ApiError } from './errors';
import { METHODS, METHOD_NAMES, type MethodName } from './methods';

export type JsonSchema = Record<string, unknown>;

const toSchema = (schema: z.ZodType, io: 'input' | 'output') =>
  z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as JsonSchema;

export interface MethodDescription {
  name: MethodName;
  /** "query" reads, "action" changes the document in one undo step, "app" works on the app. */
  kind: 'query' | 'action' | 'app';
  summary: string;
  returns: string;
  input: JsonSchema;
}

export function describeMethod(name: string): MethodDescription {
  if (!isMethod(name)) {
    throw new ApiError(
      'unknown-method',
      `There is no method called "${name}"`,
      `Methods: ${METHOD_NAMES.join(', ')}.`,
    );
  }
  const { kind, summary, returns, input } = METHODS[name];
  return { name, kind, summary, returns, input: toSchema(input, 'input') };
}

export const isMethod = (name: string): name is MethodName => Object.hasOwn(METHODS, name);

export const apiSchema = () => ({
  title: 'Comic Book Panel Manager automation API',
  methods: METHOD_NAMES.map(describeMethod),
});

export const documentSchema = (): JsonSchema => ({
  title: `Comic Book Panel Manager document, version ${CURRENT_SCHEMA_VERSION}`,
  ...toSchema(ProjectSchema, 'output'),
});
