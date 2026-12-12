<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Settings2 from '@lucide/svelte/icons/settings-2';
  import { FONT_GROUPS, fontStack, matchesFont, projectFontFamilies, type FontFamilyInfo } from '@core/text';
  import { getDocumentContext } from '../stores/document.svelte';

  interface Props {
    value: string;
    label?: string;
    onchange: (family: string) => void;
    onmanage?: () => void;
  }

  let { value, label = 'Font', onchange, onmanage }: Props = $props();

  const doc = getDocumentContext();
  const families = $derived(projectFontFamilies(doc.project));
  const current = $derived(families.find((f) => f.family === value));

  let open = $state(false);
  let query = $state('');
  let active = $state(0);
  let root: HTMLDivElement | undefined = $state();
  let search: HTMLInputElement | undefined = $state();
  const id = `font-picker-${Math.random().toString(36).slice(2, 8)}`;

  // In the order of the groups, so the arrow keys follow what is on screen.
  const shown = $derived(families.filter((f) => matchesFont(f, query, tx)));
  const groups = $derived([
    ...FONT_GROUPS.map((g) => ({ title: g.label, fonts: shown.filter((f) => f.group === g.id) })),
    { title: 'Uploaded', fonts: shown.filter((f) => f.source === 'user') },
  ]);

  function toggle() {
    open = !open;
    if (open) {
      query = '';
      active = Math.max(
        0,
        families.findIndex((f) => f.family === value),
      );
      requestAnimationFrame(() => {
        search?.focus({ preventScroll: true });
        revealActive();
      });
    }
  }

  /** Scrolls the list (only the list) so the active option shows. */
  function revealActive() {
    const list = root?.querySelector<HTMLElement>('.list');
    const option = list?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!list || !option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
  }

  function pick(font: FontFamilyInfo) {
    onchange(font.family);
    open = false;
    root?.querySelector<HTMLButtonElement>('.trigger')?.focus({ preventScroll: true });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = shown.length;
      if (n) active = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      revealActive();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const font = shown[active];
      if (font) pick(font);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      open = false;
      root?.querySelector<HTMLButtonElement>('.trigger')?.focus({ preventScroll: true });
    }
  }

  function onfocusout(e: FocusEvent) {
    if (!root?.contains(e.relatedTarget as Node | null)) open = false;
  }
</script>

<div class="field" bind:this={root} {onfocusout}>
  <span class="label" id="{id}-label">{label}</span>
  <button
    type="button"
    class="trigger"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-labelledby="{id}-label {id}-value"
    onclick={toggle}
  >
    <span id="{id}-value" class="value" style:font-family={fontStack(value)}>{current?.label ?? value}</span>
    <ChevronDown size={14} aria-hidden="true" />
  </button>
  {#if open}
    <div class="popup">
      <input
        bind:this={search}
        bind:value={query}
        class="search"
        placeholder={tr('Search fonts…')}
        aria-label={tr('Search fonts')}
        aria-controls="{id}-list"
        aria-activedescendant={shown[active] ? `${id}-opt-${active}` : undefined}
        oninput={() => (active = 0)}
        {onkeydown}
      />
      <div class="list" id="{id}-list" role="listbox" aria-label={tr('Fonts')} tabindex="-1">
        {#each groups as group (group.title)}
          {#if group.fonts.length}
            <div class="group" role="presentation">{tx(group.title)}</div>
            {#each group.fonts as font (font.family)}
              {@const index = shown.indexOf(font)}
              <div
                id="{id}-opt-{index}"
                data-index={index}
                class="option"
                class:active={index === active}
                role="option"
                aria-selected={font.family === value}
                tabindex="-1"
                onpointerenter={() => (active = index)}
                onclick={() => pick(font)}
                onkeydown={() => {}}
              >
                <span class="name" style:font-family={fontStack(font.family)}>{font.label}</span>
                {#if font.hint}<span class="note">{tx(font.hint)}</span>{/if}
              </div>
            {/each}
          {/if}
        {/each}
        {#if !shown.length}<p class="empty">{tr('No font matches.')}</p>{/if}
      </div>
      {#if onmanage}
        <button
          type="button"
          class="manage"
          onclick={() => {
            open = false;
            onmanage();
          }}
        >
          <Settings2 size={14} aria-hidden="true" />
          {tr('Manage fonts…')}
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .field {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .label {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    height: var(--control-h-md);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
  .trigger:focus-visible {
    outline: 2px solid var(--color-focus);
  }
  .value {
    overflow: hidden;
    font-size: var(--text-lg);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .popup {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: var(--z-dropdown);
    display: flex;
    flex-direction: column;
    margin-top: var(--space-2);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    box-shadow: var(--shadow-lg);
    overflow: hidden;
  }
  .search {
    margin: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
  }
  .search:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -1px;
  }
  .list {
    position: relative;
    max-height: 280px;
    overflow: auto;
    padding-bottom: var(--space-2);
  }
  .group {
    padding: var(--space-3) var(--space-4) var(--space-1);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-subtle);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .option {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4);
    cursor: pointer;
  }
  .option.active {
    background: var(--color-surface-2);
  }
  .option[aria-selected='true'] .name {
    color: var(--color-accent);
  }
  .name {
    font-size: var(--text-lg);
    white-space: nowrap;
  }
  .note {
    font-size: var(--text-xs);
    color: var(--color-text-subtle);
    white-space: nowrap;
  }
  .empty {
    margin: var(--space-3) var(--space-4);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .manage {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border: 0;
    border-top: 1px solid var(--color-border);
    background: none;
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
  }
  .manage:hover {
    background: var(--color-surface-2);
  }
</style>
