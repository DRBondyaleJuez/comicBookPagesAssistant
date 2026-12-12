import { PageSpecSchema, type ParsedPageSpec } from '@core/spec';

export type SpecResult = { spec: ParsedPageSpec; error: null } | { spec: null; error: string };

/** Reads a spec as pasted: plain JSON, or JSON in a Markdown code block with words around it. */
export function parseSpecText(text: string): SpecResult {
  const fenced = /```[a-z]*\s*\n([\s\S]*?)```/i.exec(text);
  const source = (fenced?.[1] ?? text).trim();
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch (err) {
    return { spec: null, error: `This is not valid JSON: ${(err as Error).message}` };
  }
  // The answer of getPageSpec holds the spec beside the page's id.
  if (data && typeof data === 'object' && 'spec' in data) data = data.spec;
  const parsed = PageSpecSchema.safeParse(data);
  if (parsed.success) return { spec: parsed.data, error: null };
  const issue = parsed.error.issues[0]!;
  const where = issue.path.join('.');
  return { spec: null, error: where ? `${where}: ${issue.message}` : issue.message };
}
