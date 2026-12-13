<script lang="ts" module>
  import type { ApiErrorInfo } from '@core/api';

  interface Entry {
    id: number;
    kind: 'input' | 'result' | 'log' | 'error';
    text: string;
    /** A drawn page to show under the result. */
    image?: string;
    hint?: string;
  }

  const HISTORY_KEY = 'cbpm.console.history';
  const HISTORY_MAX = 100;

  function loadHistory(): string[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
      return Array.isArray(saved) ? saved.filter((s) => typeof s === 'string') : [];
    } catch {
      return [];
    }
  }

  // The log and the variables outlive closing the console.
  let entries = $state.raw<Entry[]>([]);
  let nextId = 1;
  let past = loadHistory();

  const write = (entry: Omit<Entry, 'id'>) =>
    (entries = [...entries.slice(-199), { id: nextId++, ...entry }]);

  function describe(err: unknown): { text: string; hint?: string } {
    const { name, code, message, hint } = err as Error & Partial<ApiErrorInfo>;
    if (code) return { text: `${code}: ${message}`, hint };
    return { text: err instanceof Error ? `${name}: ${message}` : String(err) };
  }
</script>

<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import { onMount, tick } from 'svelte';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Eraser from '@lucide/svelte/icons/eraser';
  import Play from '@lucide/svelte/icons/play';
  import X from '@lucide/svelte/icons/x';
  import { getAppApi } from '../api/appApi';
  import { Button, ContextMenu, IconButton } from '../components';
  import { getEditorContext } from '../stores/editor.svelte';
  import { CONSOLE_EXAMPLES } from './examples';
  import { Repl, show } from './repl';

  const editor = getEditorContext();
  const repl = new Repl(getAppApi(), (values) =>
    write({ kind: 'log', text: values.map((v) => show(v)).join(' ') }),
  );

  let code = $state('');
  let running = $state(false);
  let input: HTMLTextAreaElement | undefined = $state();
  let log: HTMLDivElement | undefined = $state();
  let examples = $state({ open: false, x: 0, y: 0 });
  /** Position in the history while going through it; null when writing something new. */
  let at: number | null = null;
  let draft = '';

  onMount(() => input?.focus());

  // Keep the newest line in view.
  $effect(() => {
    void entries;
    void tick().then(() => log?.scrollTo({ top: log.scrollHeight }));
  });

  async function run() {
    const source = code.trim();
    if (!source || running) return;
    past = [...past.filter((p) => p !== source), source].slice(-HISTORY_MAX);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(past));
    } catch {
      // Storage full or blocked: the history lasts until the page closes.
    }
    at = null;
    code = '';
    write({ kind: 'input', text: source });
    running = true;
    try {
      const result = await repl.run(source);
      const url = (result as { dataUrl?: unknown } | null | undefined)?.dataUrl;
      write({
        kind: 'result',
        text: show(result),
        ...(typeof url === 'string' && url.startsWith('data:image/') ? { image: url } : {}),
      });
    } catch (err) {
      write({ kind: 'error', ...describe(err) });
    } finally {
      running = false;
    }
  }

  async function fill(text: string) {
    code = text;
    await tick();
    input?.focus();
    input?.setSelectionRange(text.length, text.length);
  }

  function browse(step: -1 | 1) {
    if (at === null) {
      if (step > 0 || !past.length) return false;
      draft = code;
      at = past.length;
    }
    const next = at + step;
    if (next < 0) return true;
    at = next >= past.length ? null : next;
    void fill(at === null ? draft : past[at]!);
    return true;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.isComposing || !input) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      editor.consoleOpen = false;
    } else if (e.key === 'ArrowUp' && !code.slice(0, input.selectionStart).includes('\n')) {
      if (browse(-1)) e.preventDefault();
    } else if (e.key === 'ArrowDown' && !code.slice(input.selectionEnd).includes('\n')) {
      if (browse(1)) e.preventDefault();
    }
  }

  const rows = $derived(Math.min(8, code.split('\n').length));
</script>

<section class="console" aria-label={tr('Automation console')}>
  <header>
    <h2>{tr('Automation console')}</h2>
    <span class="hint">{tr('JavaScript with the api object. Changes can be undone.')}</span>
    <Button
      size="sm"
      variant="ghost"
      icon={BookOpen}
      aria-haspopup="menu"
      onclick={(e: MouseEvent) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        examples = { open: true, x: r.left, y: r.bottom + 4 };
      }}
    >
      {tr('Examples')}
    </Button>
    <IconButton icon={Eraser} size="sm" label={tr('Clear console')} onclick={() => (entries = [])} />
    <IconButton icon={X} size="sm" label={tr('Close console')} onclick={() => (editor.consoleOpen = false)} />
  </header>
  <!-- The log scrolls, so the keyboard must reach it. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="log" role="log" aria-label={tr('Console output')} tabindex="0" bind:this={log}>
    {#each entries as entry (entry.id)}
      <div class="entry {entry.kind}">
        <pre>{entry.text}</pre>
        {#if entry.hint}<p>{entry.hint}</p>{/if}
        {#if entry.image}<img src={entry.image} alt={tr('Drawn page')} />{/if}
      </div>
    {:else}
      <p class="empty">
        {tr('Type api.help() to list what you can do, or pick an example.')}
      </p>
    {/each}
  </div>
  <div class="prompt">
    <textarea
      bind:this={input}
      bind:value={code}
      {rows}
      {onkeydown}
      aria-label={tr('Code to run')}
      placeholder={CONSOLE_EXAMPLES[1]!.code}
      spellcheck="false"
      autocapitalize="off"
      autocomplete="off"></textarea>
    <IconButton
      icon={Play}
      size="sm"
      label={tr('Run')}
      shortcut="Enter"
      disabled={running || !code.trim()}
      onclick={() => void run()}
    />
  </div>
</section>
<ContextMenu
  bind:open={examples.open}
  x={examples.x}
  y={examples.y}
  label={tr('Examples')}
  items={CONSOLE_EXAMPLES.map((ex) => ({ label: tx(ex.label), run: () => void fill(ex.code) }))}
/>

<style>
  .console {
    display: flex;
    flex: none;
    flex-direction: column;
    height: min(320px, 45vh);
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
    z-index: var(--z-sidebar);
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--color-border);
  }
  h2 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    white-space: nowrap;
  }
  .hint {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--color-text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .log {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: var(--space-3) var(--space-5);
  }
  .log:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -2px;
  }
  .entry {
    padding: var(--space-2) 0;
    font-size: var(--text-sm);
  }
  pre {
    margin: 0;
    font-family: var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }
  .input {
    border-top: 1px solid var(--color-border);
    color: var(--color-info);
  }
  .entry:first-child {
    border-top: 0;
  }
  .log :global(.entry.log) {
    padding: var(--space-1) 0;
    color: var(--color-text-muted);
  }
  .error {
    color: var(--color-danger);
  }
  .entry p {
    margin: var(--space-1) 0 0;
    color: var(--color-text-muted);
  }
  .entry img {
    display: block;
    max-height: 220px;
    margin-top: var(--space-3);
    border: 1px solid var(--color-border);
  }
  .empty {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-sm);
  }
  .prompt {
    display: flex;
    align-items: flex-end;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border-top: 1px solid var(--color-border);
  }
  textarea {
    flex: 1;
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: 1.5;
    resize: none;
  }
  textarea:focus {
    border-color: var(--color-accent);
    outline: none;
  }
  textarea::placeholder {
    color: var(--color-text-subtle);
  }
</style>
