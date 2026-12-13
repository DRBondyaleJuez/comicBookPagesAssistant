/** One chat with Claude: keeps the messages and runs the tool loop for each request. */
import Anthropic from '@anthropic-ai/sdk';
import type { TurnEnd, UnavailableReason } from '@core/bridge';
import { SYSTEM_PROMPT } from './prompt';
import { assistantTools, type AppCalls } from './tools';

export const MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 64_000;
/** Requests to the API for one message of the person; a whole chapter fits. */
const MAX_STEPS = 60;
/** Tries again after a broken answer, such as a dropped connection. */
const MAX_RETRIES = 2;

type Message = Anthropic.Beta.BetaMessageParam;

export interface Listener {
  text(kind: 'answer' | 'note', text: string): void;
  /** A new paragraph starts. */
  gap(): void;
}

export interface TurnResult {
  end: TurnEnd;
  detail?: string;
  /** Nothing of the request stayed in the conversation. */
  dropped: boolean;
}

/** A tool's input was cut off: it must not run. */
class CutOff extends Error {}

/** What went wrong, by the kind the API gives (errors in the middle of a stream have no status). */
export function failure(err: unknown): { end: TurnEnd; detail?: string } {
  if (err instanceof CutOff) return { end: 'length' };
  if (err instanceof Anthropic.CredentialsError || err instanceof Anthropic.AuthenticationError) {
    return { end: 'credentials', detail: err.message };
  }
  if (err instanceof Anthropic.PermissionDeniedError) return { end: 'credentials', detail: err.message };
  if (err instanceof Anthropic.PaymentRequiredError) return { end: 'billing', detail: err.message };
  if (err instanceof Anthropic.RateLimitError) return { end: 'rate-limit', detail: err.message };
  if (err instanceof Anthropic.APIConnectionError) return { end: 'network', detail: err.message };
  if (err instanceof Anthropic.APIError) {
    const ends: Partial<Record<string, TurnEnd>> = {
      authentication_error: 'credentials',
      permission_error: 'credentials',
      billing_error: 'billing',
      rate_limit_error: 'rate-limit',
      overloaded_error: 'overloaded',
    };
    return { end: ends[err.type ?? ''] ?? 'error', detail: err.message };
  }
  return { end: 'error', detail: err instanceof Error ? err.message : String(err) };
}

/** Whether Claude can be reached with the credentials of this computer. Sends nothing of the comic. */
export async function availability(
  client: Anthropic,
): Promise<{ available: true } | { available: false; reason: UnavailableReason; detail: string }> {
  try {
    await client.models.retrieve(MODEL);
    return { available: true };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const reason: UnavailableReason =
      err instanceof Anthropic.APIConnectionError
        ? 'network'
        : err instanceof Anthropic.NotFoundError
          ? 'model'
          : // Without a status the request never left: the SDK found no usable sign-in.
            !(err instanceof Anthropic.APIError) || err.status === 401 || err.status === 403
            ? 'credentials'
            : 'other';
    return { available: false, reason, detail };
  }
}

const asksForTools = (m: Message) =>
  m.role === 'assistant' && Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_use');

/** A conversation can't go on from tool calls nobody answered, so an interrupted last step goes. */
function settled(messages: Message[]): Message[] {
  const last = messages.at(-1);
  return last && asksForTools(last) ? messages.slice(0, -1) : messages;
}

export class Conversation {
  private messages: Message[] = [];

  constructor(
    private readonly client: () => Anthropic,
    private readonly app: AppCalls,
  ) {}

  async ask(text: string, state: unknown, signal: AbortSignal, listener: Listener): Promise<TurnResult> {
    const before = this.messages;
    const request: Message = {
      role: 'user',
      content: [
        { type: 'text', text: `<app_state>\n${JSON.stringify(state)}\n</app_state>` },
        { type: 'text', text },
      ],
    };
    const start = () =>
      this.client().beta.messages.toolRunner(
        {
          model: MODEL,
          max_tokens: MAX_TOKENS,
          max_iterations: MAX_STEPS,
          stream: true,
          // Send the whole conversation each time instead of having the API keep it for later.
          thread: false,
          // "updates" brings the short notes Claude writes between tool calls.
          thinking: { type: 'adaptive', display: 'updates' },
          output_config: { effort: 'medium' },
          // If the model declines a harmless request, the API tries its fallback model.
          fallbacks: 'default',
          betas: ['thinking-display-updates-2026-08-18', 'server-side-fallback-2026-07-01'],
          cache_control: { type: 'ephemeral' },
          system: SYSTEM_PROMPT,
          tools: assistantTools(this.app),
          messages: [...before, request],
        },
        { signal },
      );

    let runner: ReturnType<typeof start> | null = null;
    const finish = (result: Omit<TurnResult, 'dropped'>, drop = false): TurnResult => {
      const now = runner ? settled(runner.params.messages) : before;
      // Without one finished answer there is nothing to go on from.
      const dropped = drop || now.length <= before.length + 1;
      this.messages = dropped ? before : now;
      return { ...result, dropped };
    };

    try {
      runner = start();
      for (let failures = 0; ;) {
        /** Part of an answer arrived, so the connection broke in the middle. */
        let begun = false;
        try {
          let last: Anthropic.Beta.BetaMessage | null = null;
          for await (const stream of runner) {
            begun = false;
            for await (const event of stream) {
              begun = true;
              if (event.type === 'content_block_start') {
                if (event.content_block.type === 'text' || event.content_block.type === 'thinking') {
                  listener.gap();
                }
              } else if (event.type === 'content_block_delta') {
                if (event.delta.type === 'text_delta') listener.text('answer', event.delta.text);
                if (event.delta.type === 'thinking_delta' && event.delta.thinking) {
                  listener.text('note', event.delta.thinking);
                }
              }
            }
            last = await stream.finalMessage();
            failures = 0;
            // A refusal can cut a tool call short, so leave before anything runs. The
            // refused exchange is forgotten: kept, it would be refused again.
            if (last.stop_reason === 'refusal') {
              const detail = last.stop_details?.explanation ?? undefined;
              return finish({ end: 'refusal', ...(detail ? { detail } : {}) }, true);
            }
            if (last.stop_reason === 'max_tokens' && last.content.some((b) => b.type === 'tool_use')) {
              throw new CutOff();
            }
          }
          const end = last?.stop_reason;
          return finish({ end: end === 'tool_use' ? 'steps' : end === 'max_tokens' ? 'length' : 'end' });
        } catch (err) {
          // The SDK already tried requests that failed again. What is left is a connection
          // cut in the middle of an answer or tool input that isn't JSON: ask once more.
          const final =
            signal.aborted ||
            err instanceof CutOff ||
            (err instanceof Anthropic.APIError && !(begun && err instanceof Anthropic.APIConnectionError)) ||
            err instanceof Anthropic.CredentialsError;
          if (final || failures++ >= MAX_RETRIES) throw err;
          runner = this.client().beta.messages.toolRunner(
            { ...runner.params, stream: true, thread: false },
            { signal },
          );
        }
      }
    } catch (err) {
      if (signal.aborted) return finish({ end: 'stopped' });
      return finish(failure(err));
    }
  }
}
