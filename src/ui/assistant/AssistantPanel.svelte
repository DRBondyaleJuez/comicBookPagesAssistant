<!-- The chat with the assistant, in the inspector's place. Off until the person turns it on. -->
<script lang="ts">
  import { tr } from '@ui/i18n';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import MessageSquarePlus from '@lucide/svelte/icons/message-square-plus';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Square from '@lucide/svelte/icons/square';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import X from '@lucide/svelte/icons/x';
  import type { UnavailableReason } from '@core/bridge';
  import { Button, IconButton, Modal, toasts } from '../components';
  import { assistantLink as link, type ChatItem, type ConnectProblem } from './assistantLink.svelte';

  const uid = $props.id();
  let code = $state('');
  let confirmUndo = $state(false);
  let log: HTMLElement | undefined = $state();
  let field: HTMLTextAreaElement | undefined = $state();
  /** New text keeps the end in view, unless the person scrolled up to read. */
  let atEnd = true;

  $effect(() => {
    const last = link.items.at(-1);
    // Read so that this runs for every bit of text.
    void (last && 'text' in last && last.text);
    void link.activity;
    if (log && atEnd) log.scrollTop = log.scrollHeight;
  });

  const problemText = (problem: ConnectProblem) => {
    switch (problem) {
      case 'not-running':
        return tr('No assistant is running on this computer. Start it with the command above.');
      case 'wrong-code':
        return tr('That is not the code the terminal shows now. Look at its last line.');
      case 'version':
        return tr('The assistant program is a different version. Build it again and restart it.');
      case 'lost':
        return tr('The assistant program stopped. Start it again to go on.');
    }
  };

  const unavailableText = (reason: UnavailableReason) => {
    switch (reason) {
      case 'credentials':
        return tr('This computer is not signed in to the Claude API.');
      case 'network':
        return tr('The Claude API can’t be reached. Check the internet connection.');
      case 'model':
        return tr('Your account can’t use the model {0}.', 'Claude Opus 5.5');
      case 'other':
        return tr('The Claude API answered with an error.');
    }
  };

  const endText = (end: Extract<ChatItem, { kind: 'end' }>['end']) => {
    switch (end) {
      case 'stopped':
        return tr('Stopped. What it had already changed stays.');
      case 'refusal':
        return tr('Claude declined this request, and it is not part of the chat any more.');
      case 'length':
        return tr('The answer got too long and was cut off. Ask for it in smaller parts.');
      case 'steps':
        return tr('It stopped after many steps. Ask it to go on if something is missing.');
      case 'credentials':
        return tr('This computer is not signed in to the Claude API.');
      case 'billing':
        return tr('Your Claude API account has a billing problem or no credit left.');
      case 'rate-limit':
        return tr('Too many requests for your account right now. Wait a moment and try again.');
      case 'overloaded':
        return tr('Claude is very busy right now. Try again in a moment.');
      case 'network':
        return tr('The connection to the Claude API broke. Try again.');
      case 'error':
        return tr('Something went wrong, so there is no answer.');
    }
  };

  function ask() {
    atEnd = true;
    link.ask();
    field?.focus();
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    ask();
  }
  function connect(e: SubmitEvent) {
    e.preventDefault();
    link.connect(code);
    code = '';
  }
  function undoAll() {
    if (link.mixed && !confirmUndo) {
      confirmUndo = true;
      return;
    }
    confirmUndo = false;
    link.undoAll();
    toasts.show(tr('The assistant’s changes are undone'));
  }
  function show(item: Extract<ChatItem, { kind: 'change' }>) {
    if (!link.show(item.changes)) toasts.show(tr('That page is not in the comic any more'));
  }
</script>

<aside class="assistant" aria-labelledby="{uid}-title">
  <header>
    <h2 id="{uid}-title">{tr('Assistant')}</h2>
    {#if link.status === 'open'}
      <IconButton
        icon={MessageSquarePlus}
        label={tr('New chat')}
        size="sm"
        disabled={!link.items.length}
        onclick={() => link.newChat()}
      />
    {/if}
    <IconButton icon={X} label={tr('Close assistant')} size="sm" onclick={() => (link.panelOpen = false)} />
  </header>

  {#if link.status === 'off'}
    <div class="page">
      <p>
        {tr(
          'Ask in your own words for layouts, balloons and changes to this comic. The assistant works on the page in front of you, and you can undo everything it does.',
        )}
      </p>
      <h3>{tr('What turning it on means')}</h3>
      <ul>
        <li>
          {tr(
            'Your messages and what the assistant looks at (the comic’s text, notes and layout, and pictures of its pages) are sent to the Claude API, by Anthropic.',
          )}
        </li>
        <li>{tr('What it uses is billed to your own Claude API account.')}</li>
        <li>{tr('Nothing is sent until you write to it.')}</li>
      </ul>
      <Button variant="primary" onclick={() => link.turnOn()}>{tr('Turn on the assistant')}</Button>
    </div>
  {:else if link.status !== 'open'}
    <div class="page">
      <h3>{tr('Connect the assistant')}</h3>
      <ol>
        <li>
          {tr('In a terminal, in this app’s folder, run:')}
          <code class="command">npm run assistant</code>
        </li>
        <li>{tr('Type the code it shows:')}</li>
      </ol>
      <form onsubmit={connect}>
        <input
          class="code"
          type="text"
          autocomplete="off"
          spellcheck="false"
          maxlength="20"
          placeholder="XXXX-XXXX"
          aria-label={tr('Code from the terminal')}
          aria-describedby="{uid}-problem"
          bind:value={code}
        />
        <Button type="submit" variant="primary" disabled={!code.trim() || link.status === 'connecting'}>
          {link.status === 'connecting' ? tr('Connecting…') : tr('Connect')}
        </Button>
      </form>
      <p id="{uid}-problem" class="problem" role="status">
        {link.problem ? problemText(link.problem) : ''}
      </p>
      <p class="muted">{tr('tools/mcp-server/README.md explains the setup.')}</p>
      <button type="button" class="link" onclick={() => link.turnOff()}>{tr('Turn off')}</button>
    </div>
  {:else}
    {#if link.available === false}
      <div class="unavailable" role="status">
        <strong>{tr('Assistant unavailable')}</strong>
        <p>{unavailableText(link.reason)}</p>
        {#if link.reason === 'credentials'}
          <p>{tr('Sign in from a terminal, then check again:')}</p>
          <code class="command">ant auth login</code>
          <p class="muted">
            {tr('Or stop the assistant, set {0} to an API key and start it again.', 'ANTHROPIC_API_KEY')}
          </p>
        {/if}
        {#if link.detail}<p class="muted detail">{link.detail}</p>{/if}
        <Button size="sm" icon={RefreshCw} onclick={() => link.check()}>{tr('Check again')}</Button>
      </div>
    {/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class="log"
      role="log"
      aria-label={tr('Chat')}
      aria-busy={link.busy}
      tabindex="0"
      bind:this={log}
      onscroll={() => log && (atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40)}
    >
      {#if !link.items.length && link.available !== false}
        <div class="hints">
          <p class="muted">{tr('Ask for something, or start with one of these:')}</p>
          {#each [tr('Lay out this page with five panels, the biggest one last'), tr('Is the reading order on this page clear?'), tr('Write short notes for what each panel should show')] as hint (hint)}
            <button
              type="button"
              class="hint"
              onclick={() => {
                link.draft = hint;
                field?.focus();
              }}
            >
              {hint}
            </button>
          {/each}
        </div>
      {/if}
      {#each link.items as item (item.id)}
        {#if item.kind === 'change'}
          {#if item.changes.length}
            <button type="button" class="chip" data-testid="assistant-change" onclick={() => show(item)}>
              <span>{item.text}</span>
              {#if item.page}<small>{tr('Page {0}', item.page)}</small>{/if}
            </button>
          {:else}
            <div class="chip" data-testid="assistant-change"><span>{item.text}</span></div>
          {/if}
        {:else if item.kind === 'end'}
          <p class="end" class:calm={item.end === 'stopped' || item.end === 'steps'}>
            {endText(item.end)}
            {#if item.detail}<small>{item.detail}</small>{/if}
          </p>
        {:else if item.kind === 'undone'}
          <p class="end calm">{tr('You undid all its changes.')}</p>
        {:else}
          <!-- In one line: the text keeps its spaces, so any here would show. -->
          <!-- prettier-ignore -->
          <p class={item.kind}>{#if item.kind === 'person'}<span class="visually-hidden">{tr('You:')}</span>{/if}{item.text}</p>
        {/if}
      {/each}
      {#if link.busy}
        <p class="activity"><span class="dot" aria-hidden="true"></span>{link.activity || tr('Working…')}</p>
      {/if}
    </div>

    <footer>
      {#if link.changes}
        <div class="undo">
          <span>{link.changes === 1 ? tr('1 change') : tr('{0} changes', link.changes)}</span>
          <Button size="sm" icon={Undo2} disabled={link.busy} onclick={undoAll}>
            {tr('Undo all assistant changes')}
          </Button>
        </div>
      {/if}
      <div class="write">
        <textarea
          rows="3"
          aria-label={tr('Message to the assistant')}
          placeholder={tr('What should change?')}
          maxlength="100000"
          bind:this={field}
          bind:value={link.draft}
          {onkeydown}></textarea>
        {#if link.busy}
          <Button icon={Square} onclick={() => link.stop()}>{tr('Stop')}</Button>
        {:else}
          <Button
            variant="primary"
            icon={ArrowUp}
            disabled={!link.draft.trim() || !link.available}
            onclick={ask}
          >
            {tr('Send')}
          </Button>
        {/if}
      </div>
      <p class="label">
        {tr('On: messages and pages go to the Claude API, on your account.')}
        <button type="button" class="link" onclick={() => link.turnOff()}>{tr('Turn off')}</button>
      </p>
    </footer>
  {/if}
</aside>

<Modal bind:open={confirmUndo} title={tr('Undo your changes too?')} width="420px">
  <p>
    {tr(
      'You also changed the comic after the assistant started. Going back to before its first change undoes your changes too. You can bring everything back with Undo.',
    )}
  </p>
  {#snippet footer()}
    <Button variant="ghost" onclick={() => (confirmUndo = false)}>{tr('Cancel')}</Button>
    <Button variant="danger" onclick={undoAll}>{tr('Undo both')}</Button>
  {/snippet}
</Modal>

<style>
  .assistant {
    display: flex;
    flex-direction: column;
    height: 100%;
    border-left: 1px solid var(--color-border);
    background: var(--color-surface);
    font-size: var(--text-sm);
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-5);
    border-bottom: 1px solid var(--color-border);
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: var(--text-md);
    font-weight: var(--weight-semibold);
  }
  h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  p {
    margin: 0;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .detail {
    font-size: var(--text-xs);
  }
  .page {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-4);
    padding: var(--space-5);
    overflow-y: auto;
  }
  ul,
  ol {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding-left: var(--space-5);
    line-height: 1.5;
  }
  .muted {
    color: var(--color-text-muted);
  }
  .command {
    display: block;
    width: fit-content;
    margin-top: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--color-surface-3);
    font-family: var(--font-mono);
    user-select: all;
  }
  form {
    display: flex;
    gap: var(--space-3);
    width: 100%;
  }
  input,
  textarea {
    min-width: 0;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    background: var(--color-bg);
    color: var(--color-text);
    font: inherit;
  }
  .code {
    flex: 1;
    padding: 0 var(--space-3);
    font-family: var(--font-mono);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .code::placeholder {
    color: var(--color-text-subtle);
  }
  .problem {
    color: var(--color-warning);
  }
  .problem:empty {
    display: none;
  }
  .unavailable {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
    margin: var(--space-4);
    padding: var(--space-4);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
  .log {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
    padding: var(--space-4);
    overflow-y: auto;
  }
  .log > * {
    flex: none;
  }
  .person {
    align-self: flex-end;
    max-width: 90%;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--color-surface-3);
    white-space: pre-wrap;
  }
  .answer {
    white-space: pre-wrap;
  }
  .note {
    color: var(--color-text-muted);
    white-space: pre-wrap;
  }
  .hints {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .hint,
  .chip {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    width: 100%;
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
    line-height: 1.4;
    text-align: left;
  }
  .hint {
    padding: var(--space-3) var(--space-4);
  }
  button.hint,
  button.chip {
    cursor: pointer;
  }
  button.hint:hover,
  button.chip:hover {
    border-color: var(--color-border-strong);
    background: var(--color-surface-3);
  }
  .chip span {
    overflow-wrap: anywhere;
  }
  .chip small {
    flex: none;
    color: var(--color-text-muted);
    font-size: var(--text-xs);
  }
  .end {
    color: var(--color-danger);
  }
  .end.calm {
    color: var(--color-text-muted);
  }
  .end small {
    display: block;
    color: var(--color-text-muted);
    font-size: var(--text-xs);
  }
  .activity {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--color-text-muted);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-full);
    background: var(--color-accent);
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.3;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dot {
      animation: none;
    }
  }
  footer {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    border-top: 1px solid var(--color-border);
  }
  .undo {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    color: var(--color-text-muted);
  }
  .write {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-3);
  }
  textarea {
    width: 100%;
    padding: var(--space-3);
    line-height: 1.5;
    resize: vertical;
  }
  .label {
    color: var(--color-text-muted);
    font-size: var(--text-xs);
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
