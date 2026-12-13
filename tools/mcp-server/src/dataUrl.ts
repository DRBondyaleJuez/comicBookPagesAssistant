/** Turns "data:image/png;base64,…" into its parts. */
export function splitDataUrl(url: string): { mimeType: string; data: string } {
  const comma = url.indexOf(',');
  return { mimeType: url.slice(5, comma).replace(/;.*$/, ''), data: url.slice(comma + 1) };
}
