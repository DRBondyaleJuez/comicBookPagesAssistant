/** Markdown files are bundled as text (see tsup.config.ts). */
declare module '*.md' {
  const text: string;
  export default text;
}
