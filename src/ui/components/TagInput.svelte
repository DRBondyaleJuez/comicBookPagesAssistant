<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import X from '@lucide/svelte/icons/x';

  interface Props {
    label: string;
    tags: readonly string[];
    /** Returns suggestions for the typed text, excluding tags already present. */
    suggest?: (query: string, current: readonly string[]) => string[];
    placeholder?: string;
    /** Optional CSS color for the chips' marker dot. */
    tone?: string;
    onchange: (tags: string[]) => void;
  }

  let { label: labelText, tags, suggest, placeholder = 'Add…', tone, onchange }: Props = $props();
  const label = $derived(tx(labelText));
  const id = $props.id();

  let query = $state('');
  let focused = $state(false);
  let active = $state(-1);
  let input: HTMLInputElement | undefined = $state();

  const options = $derived(focused && suggest ? suggest(query, tags) : []);

  /** Adds every comma-separated entry of `text` that is not already present. */
  function addFrom(text: string, keepLast = false) {
    const parts = text.split(',');
    const rest = keepLast ? (parts.pop() ?? '') : '';
    const next = [...tags];
    for (const part of parts) {
      const t = part.trim();
      if (t && !next.some((x) => x.toLocaleLowerCase() === t.toLocaleLowerCase())) next.push(t);
    }
    if (next.length !== tags.length) onchange(next);
    query = rest.trimStart();
    active = -1;
  }

  const add = (tag: string | undefined) => addFrom(tag ?? '');

  /** Typing or pasting "a, b, c" adds every complete entry. */
  function splitOnComma() {
    active = -1;
    if (query.includes(',')) addFrom(query, true);
  }

  function remove(index: number) {
    onchange(tags.filter((_, i) => i !== index));
    input?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    const picked = active >= 0 ? options[active] : undefined;
    if (e.key === 'Enter' || e.key === ',') {
      if (!picked && !query.trim()) return;
      e.preventDefault();
      add(picked ?? query);
    } else if (e.key === 'Tab' && query.trim()) {
      e.preventDefault();
      add(picked ?? query);
    } else if (e.key === 'Backspace' && !query && tags.length) {
      remove(tags.length - 1);
    } else if (e.key === 'ArrowDown' && options.length) {
      e.preventDefault();
      active = (active + 1) % options.length;
    } else if (e.key === 'ArrowUp' && options.length) {
      e.preventDefault();
      active = (active - 1 + options.length) % options.length;
    } else if (e.key === 'Escape' && (query || options.length)) {
      e.stopPropagation();
      query = '';
      input?.blur();
    }
  }
</script>

<div class="tag-input">
  <label class="label" for="{id}-input">{label}</label>
  <div class="box" class:focused>
    {#each tags as tag, i (tag)}
      <span class="chip" style:--tone={tone}>
        {tag}
        <button type="button" aria-label={tr('Remove {0}', tag)} onclick={() => remove(i)}>
          <X size={11} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </span>
    {/each}
    <input
      bind:this={input}
      id="{id}-input"
      role="combobox"
      aria-expanded={options.length > 0}
      aria-controls="{id}-list"
      aria-autocomplete="list"
      aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
      autocomplete="off"
      placeholder={tags.length ? '' : tx(placeholder)}
      bind:value={query}
      onfocus={() => (focused = true)}
      onblur={() => {
        focused = false;
        active = -1;
        if (query.trim()) add(query);
      }}
      oninput={splitOnComma}
      {onkeydown}
    />
  </div>
  {#if options.length}
    <ul class="options" id="{id}-list" role="listbox" aria-label={tr('Suggestions')}>
      {#each options as option, i (option)}
        <li
          id="{id}-opt-{i}"
          role="option"
          aria-selected={i === active}
          tabindex="-1"
          onmousedown={(e) => {
            e.preventDefault();
            add(option);
          }}
        >
          {option}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .tag-input {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .label {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .box {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--control-h-md);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
  }
  .box.focused {
    border-color: var(--color-accent);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    height: 22px;
    padding: 0 var(--space-1) 0 var(--space-3);
    border-radius: var(--radius-full);
    background: var(--color-surface-3);
    font-size: var(--text-sm);
    color: var(--color-text);
  }
  .chip::before {
    content: '';
    width: 6px;
    height: 6px;
    margin-right: var(--space-1);
    border-radius: 50%;
    background: var(--tone, var(--color-text-subtle));
  }
  .chip button {
    display: inline-grid;
    place-items: center;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--color-text-subtle);
    cursor: pointer;
  }
  .chip button:hover {
    background: var(--color-border);
    color: var(--color-text);
  }
  input {
    flex: 1;
    min-width: 60px;
    height: 22px;
    padding: 0 var(--space-1);
    border: 0;
    background: transparent;
    font-size: var(--text-md);
    color: var(--color-text);
  }
  input:focus {
    outline: none;
  }
  .options {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: var(--z-dropdown);
    margin: var(--space-1) 0 0;
    padding: var(--space-2);
    list-style: none;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface-3);
    box-shadow: var(--shadow-lg);
  }
  .options li {
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-sm);
    font-size: var(--text-md);
    cursor: pointer;
  }
  .options li:hover,
  .options li[aria-selected='true'] {
    background: var(--color-accent-soft);
  }
</style>
