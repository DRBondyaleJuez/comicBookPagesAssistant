import { z } from 'zod';
import { CommandError } from '../commands';
import { LayoutError } from '../layout';

/** What every failed call reports: a stable code, what went wrong and, when known, what to do. */
export interface ApiErrorInfo {
  code: string;
  message: string;
  hint?: string;
}

export class ApiError extends Error implements ApiErrorInfo {
  constructor(
    readonly code: string,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  toJSON(): ApiErrorInfo {
    return { code: this.code, message: this.message, ...(this.hint ? { hint: this.hint } : {}) };
  }
}

/** The first few problems Zod found, as "path: message" lines. */
function zodMessage(error: z.ZodError): string {
  const lines = error.issues.slice(0, 4).map((i) => {
    const where = i.path.map(String).join('.');
    return where ? `${where}: ${i.message}` : i.message;
  });
  const more = error.issues.length - lines.length;
  return lines.join('; ') + (more > 0 ? `; and ${more} more` : '');
}

/** Any error as an ApiError; `method` names the call in messages about its input. */
export function toApiError(err: unknown, method?: string): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof CommandError) return new ApiError(err.code, err.message, err.hint);
  if (err instanceof z.ZodError) {
    return new ApiError(
      'invalid-input',
      method ? `${method}: ${zodMessage(err)}` : zodMessage(err),
      method ? `Call help("${method}") to see what it takes.` : undefined,
    );
  }
  if (err instanceof LayoutError) return new ApiError('invalid-layout', err.message);
  return new ApiError('internal', err instanceof Error ? err.message : String(err));
}
