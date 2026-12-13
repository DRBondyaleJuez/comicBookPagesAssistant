/** The assistant's tools: the same API methods the MCP server offers, run by the app. */
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ToolError } from '@anthropic-ai/sdk/lib/tools/ToolError';
import type { BetaRunnableTool } from '@anthropic-ai/sdk/lib/tools/BetaRunnableTool';
import { z } from 'zod';
import { METHODS, toApiError, type JsonSchema, type RenderedPage } from '@core/api';
import { isAssistantMethod } from '@core/bridge';
import { METHOD_TOOLS, SERVER_TOOLS, forTools, methodOf, toolList, type MethodTool } from '../tools';
import { splitDataUrl } from '../dataUrl';

/** Runs methods in the app. */
export interface AppCalls {
  call(method: string, input: unknown): Promise<unknown>;
  batch(steps: { method: string; input?: unknown; as?: string }[], label?: string): Promise<unknown>;
}

type Content = Exclude<Awaited<ReturnType<BetaRunnableTool['run']>>, string>;

/** Methods that only look; they can't be part of a batch. */
const changesComic = (method: string) =>
  Object.hasOwn(METHODS, method) && METHODS[method as keyof typeof METHODS].kind === 'action';

const BatchInput = z.strictObject({
  steps: z
    .array(
      z.strictObject({
        method: z.string(),
        input: z.record(z.string(), z.unknown()).optional(),
        as: z.string().optional(),
      }),
    )
    .min(1),
  label: z.string().optional(),
});

/** Errors go back to the model in the tools' own names, without the stack. */
async function report<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const { code, message, hint } = toApiError(err);
    const advice = hint && !hint.startsWith('Call help(') ? `\n${forTools(hint)}` : '';
    throw new ToolError(`${code}: ${forTools(message)}${advice}`);
  }
}

/**
 * The SDK describes the parsed input, where fields with a default look
 * required, so the model gets the same description as MCP clients instead.
 */
const describedBy = (tool: BetaRunnableTool, schema: JsonSchema) =>
  ({ ...tool, input_schema: schema }) as BetaRunnableTool;

function picture({ dataUrl, width, height }: RenderedPage): Content {
  const { mimeType, data } = splitDataUrl(dataUrl);
  return [
    {
      type: 'image',
      source: { type: 'base64', media_type: mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png', data },
    },
    { type: 'text', text: `${width} × ${height} px` },
  ];
}

export function assistantTools(app: AppCalls): BetaRunnableTool[] {
  const described = new Map(toolList().map((t) => [t.name, t]));
  const methodTools = (Object.keys(METHOD_TOOLS) as MethodTool[]).flatMap((name) => {
    const method = METHOD_TOOLS[name];
    if (!isAssistantMethod(method)) return [];
    const { description, inputSchema } = described.get(name)!;
    const tool = betaZodTool({
      name,
      description,
      inputSchema: METHODS[method].input as z.ZodType<Record<string, unknown>>,
      eager_input_streaming: true,
      run: (input) =>
        report(async () => {
          const result = await app.call(method, method === 'undo' ? { ...input, onlyMine: true } : input);
          return method === 'renderPagePreview'
            ? picture(result as RenderedPage)
            : JSON.stringify(result ?? null);
        }),
    });
    return [describedBy(tool, inputSchema)];
  });
  const batch = betaZodTool({
    name: 'run_batch',
    description: SERVER_TOOLS.run_batch.description,
    inputSchema: BatchInput,
    eager_input_streaming: true,
    run: ({ steps, label }) =>
      report(async () => {
        const list = steps.map((s) => ({ ...s, method: methodOf(s.method) }));
        const wrong = list.findIndex((s) => !isAssistantMethod(s.method) || !changesComic(s.method));
        if (wrong >= 0) {
          throw new Error(
            `Step ${wrong + 1}: ${steps[wrong]!.method} can’t be part of a batch, only tools that change the comic`,
          );
        }
        return JSON.stringify(await app.batch(list, label));
      }),
  });
  return [...methodTools, describedBy(batch, SERVER_TOOLS.run_batch.inputSchema)];
}
