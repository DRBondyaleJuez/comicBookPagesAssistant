<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import ArrowLeftToLine from '@lucide/svelte/icons/arrow-left-to-line';
  import ArrowRightToLine from '@lucide/svelte/icons/arrow-right-to-line';
  import {
    checkSettings,
    createProject,
    defaultSettings,
    type Project,
    type ProjectSettings,
  } from '@core/model';
  import { Button, Modal, NumberField, toasts } from '../components';
  import PageFormatForm from '../project/PageFormatForm.svelte';
  import PagePreview from '../project/PagePreview.svelte';

  interface Props {
    open: boolean;
    oncreate: (project: Project) => void | Promise<void>;
  }
  let { open = $bindable(false), oncreate }: Props = $props();

  type Start = 'blank' | 'chapters' | 'template';

  let step = $state(0);
  let name = $state('');
  let settings = $state<ProjectSettings>(defaultSettings());
  let start = $state<Start>('chapters');
  let chapters = $state(1);
  let pages = $state(8);
  let busy = $state(false);

  const steps = ['Story', 'Page format', 'Start with'];
  const settingsOk = $derived(checkSettings(settings).length === 0);
  const canNext = $derived(step === 0 ? name.trim().length > 0 : step === 1 ? settingsOk : true);

  $effect(() => {
    if (open) {
      step = 0;
      name = '';
      settings = defaultSettings();
      start = 'chapters';
      chapters = 1;
      pages = 8;
    }
  });

  function setDirection(dir: 'ltr' | 'rtl') {
    settings = { ...settings, readingDirection: dir };
  }

  async function create() {
    busy = true;
    try {
      // Plain copy: IndexedDB cannot store Svelte state proxies.
      const plain = $state.snapshot(settings);
      const project =
        start === 'blank'
          ? createProject({ name: name.trim(), settings: plain, chapters: 1, pagesPerChapter: 1 })
          : createProject({ name: name.trim(), settings: plain, chapters, pagesPerChapter: pages });
      await oncreate(project);
      open = false;
    } catch (err) {
      toasts.show(`Could not create the comic: ${err instanceof Error ? err.message : String(err)}`, {
        kind: 'error',
      });
    } finally {
      busy = false;
    }
  }

  function next() {
    if (!canNext) return;
    if (step < steps.length - 1) step++;
    else void create();
  }
</script>

<Modal bind:open title={tr('New comic')} width="820px">
  <ol class="steps" aria-label={tr('Steps')}>
    {#each steps as label, i (label)}
      <li class:active={i === step} class:done={i < step} aria-current={i === step ? 'step' : undefined}>
        <span class="n">{i + 1}</span>{tx(label)}
      </li>
    {/each}
  </ol>

  <form
    onsubmit={(e) => {
      e.preventDefault();
      next();
    }}
  >
    {#if step === 0}
      <div class="stack">
        <label class="field">
          <span>{tr('Title')}</span>
          <!-- svelte-ignore a11y_autofocus -->
          <input
            type="text"
            bind:value={name}
            placeholder={tr('e.g. The Midnight Courier')}
            maxlength="200"
            autofocus
          />
        </label>
        <fieldset>
          <legend>{tr('Reading direction')}</legend>
          <div class="choices two">
            <button
              type="button"
              class="choice"
              class:selected={settings.readingDirection === 'ltr'}
              aria-pressed={settings.readingDirection === 'ltr'}
              onclick={() => setDirection('ltr')}
            >
              <ArrowRightToLine size={20} aria-hidden="true" />
              <strong>{tr('Left to right')}</strong>
              <span>{tr('Western comics, bandes dessinées, webtoons')}</span>
            </button>
            <button
              type="button"
              class="choice"
              class:selected={settings.readingDirection === 'rtl'}
              aria-pressed={settings.readingDirection === 'rtl'}
              onclick={() => setDirection('rtl')}
            >
              <ArrowLeftToLine size={20} aria-hidden="true" />
              <strong>{tr('Right to left')}</strong>
              <span>{tr('Manga')}</span>
            </button>
          </div>
        </fieldset>
      </div>
    {:else if step === 1}
      <div class="format">
        <PageFormatForm bind:settings />
        <div class="side"><PagePreview {settings} /></div>
      </div>
    {:else}
      <div class="choices">
        <label class="choice row" class:selected={start === 'blank'}>
          <input type="radio" name="start" value="blank" bind:group={start} />
          <span><strong>{tr('Blank')}</strong><span>{tr('One chapter with a single page.')}</span></span>
        </label>
        <div class="choice row" class:selected={start === 'chapters'}>
          <input id="start-chapters" type="radio" name="start" value="chapters" bind:group={start} />
          <span>
            <label for="start-chapters"><strong>{tr('Chapters and pages')}</strong></label>
            <span>{tr('Set up the structure now; you can change it any time.')}</span>
            {#if start === 'chapters'}
              <span class="counts">
                <NumberField label={tr('Chapters')} bind:value={chapters} min={1} max={50} precision={0} />
                <NumberField
                  label={tr('Pages per chapter')}
                  bind:value={pages}
                  min={1}
                  max={200}
                  precision={0}
                  width="120px"
                />
                <span class="total">{tr('{0} pages', chapters * pages)}</span>
              </span>
            {/if}
          </span>
        </div>
        <label class="choice row disabled">
          <input type="radio" name="start" value="template" disabled />
          <span>
            <strong>{tr('Layout template')}</strong><span>
              {tr('Start from a page layout. Coming in Phase 3.')}
            </span>
          </span>
        </label>
      </div>
    {/if}
    <button type="submit" hidden aria-hidden="true" tabindex="-1"></button>
  </form>

  {#snippet footer()}
    {#if step > 0}<Button variant="ghost" onclick={() => step--}>{tr('Back')}</Button>{/if}
    <Button variant="primary" disabled={!canNext || busy} onclick={next}>
      {step < steps.length - 1 ? tr('Next') : busy ? tr('Creating…') : tr('Create comic')}
    </Button>
  {/snippet}
</Modal>

<style>
  .steps {
    display: flex;
    gap: var(--space-6);
    margin: 0 0 var(--space-8);
    padding: 0;
    list-style: none;
    font-size: var(--text-sm);
    color: var(--color-text-subtle);
  }
  .steps li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .n {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    border: 1px solid var(--color-border-strong);
    font-size: var(--text-xs);
  }
  .active {
    color: var(--color-text);
    font-weight: var(--weight-semibold);
  }
  .active .n {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-text-on-accent);
  }
  .done .n {
    background: var(--color-surface-3);
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  .field input {
    height: var(--control-h-lg);
    padding: 0 var(--space-5);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    font-size: var(--text-lg);
    font-weight: var(--weight-regular);
  }
  .field input:focus {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px var(--color-accent-soft);
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: var(--space-4);
    padding: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
  }
  .format {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 220px;
    gap: var(--space-8);
  }
  .side {
    position: sticky;
    top: 0;
    align-self: start;
    height: 380px;
  }
  .choices {
    display: grid;
    gap: var(--space-4);
  }
  .choices.two {
    grid-template-columns: 1fr 1fr;
  }
  .choice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-6);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface-2);
    text-align: left;
    cursor: pointer;
  }
  .choice.row {
    flex-direction: row;
    gap: var(--space-5);
  }
  .choice.row > span {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .choice span {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .choice label {
    cursor: pointer;
  }
  .choice strong {
    font-size: var(--text-md);
    color: var(--color-text);
  }
  .choice.selected {
    border-color: var(--color-accent);
    background: var(--color-accent-soft);
  }
  .choice.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .choice input[type='radio'] {
    margin-top: 3px;
    accent-color: var(--color-accent);
  }
  .counts {
    display: flex !important;
    flex-direction: row !important;
    align-items: flex-end;
    gap: var(--space-5) !important;
    margin-top: var(--space-4);
  }
  .total {
    padding-bottom: var(--space-3);
  }
</style>
