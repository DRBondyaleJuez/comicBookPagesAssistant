<script lang="ts">
  import { tr, tx } from '@ui/i18n';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Upload from '@lucide/svelte/icons/upload';
  import X from '@lucide/svelte/icons/x';
  import { addFonts, removeFonts } from '@core/commands';
  import { BUNDLED_FONTS, FONT_GROUPS, fontStack, weightName } from '@core/text';
  import type { FontRef } from '@core/model';
  import { getFontRegistry } from '@services/fonts';
  import { Button, IconButton, Modal, Select, Toggle, toasts } from '../components';
  import { formatBytes } from '../lib/format';
  import { getDocumentContext } from '../stores/document.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  const doc = getDocumentContext();
  const registry = getFontRegistry();
  const userFonts = $derived(doc.project.fonts.filter((f) => f.source === 'user'));
  const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => ({
    value: String(w),
    label: `${w} · ${weightName(w)}`,
  }));
  const SAMPLE = 'POW! Hello there…';

  /** Files read and stored, waiting for their family name to be checked. */
  let pending = $state<FontRef[]>([]);
  let busy = $state(false);
  let input: HTMLInputElement | undefined = $state();

  async function onfiles(files: FileList | null) {
    if (!files?.length) return;
    busy = true;
    for (const file of Array.from(files)) {
      try {
        pending.push(await registry.import(file));
      } catch (err) {
        toasts.show(err instanceof Error ? err.message : `Could not read ${file.name}`, { kind: 'error' });
      }
    }
    busy = false;
    if (input) input.value = '';
  }

  function add() {
    const fonts = pending.map((f) => ({ ...f, family: f.family.trim() || 'Custom font' }));
    if (!fonts.length) return;
    doc.run(addFonts, { fonts });
    // A refused face (already in the project) stays listed so it can be renamed.
    pending = pending.filter((p) => !doc.project.fonts.some((f) => f.id === p.id));
  }
</script>

<Modal bind:open title={tr('Fonts')} width="640px">
  <div class="body">
    <section>
      <h3>{tr('In this project')}</h3>
      {#if userFonts.length}
        <ul class="fonts">
          {#each userFonts as font (font.id)}
            <li>
              <span
                class="sample"
                style:font-family={fontStack(font.family)}
                style:font-weight={font.weight ?? 400}
              >
                {font.family}
              </span>
              <span class="meta">
                {weightName(font.weight ?? 400)}{font.italic ? ` ${tr('italic')}` : ''} · {font.fileName ??
                  tr('font file')}
                {#if font.bytes}· {formatBytes(font.bytes)}{/if}
              </span>
              <IconButton
                icon={Trash2}
                size="sm"
                label={tr('Remove {0}', font.family)}
                onclick={() => doc.run(removeFonts, { ids: [font.id] })}
              />
            </li>
          {/each}
        </ul>
      {:else}
        <p class="hint">
          {tr('No uploaded fonts yet. Add TTF, OTF, WOFF or WOFF2 files; they are saved with the project.')}
        </p>
      {/if}
      <input
        bind:this={input}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        multiple
        class="visually-hidden"
        aria-label={tr('Font files')}
        onchange={(e) => onfiles(e.currentTarget.files)}
      />
      <Button icon={Upload} disabled={busy} onclick={() => input?.click()}>
        {busy ? tr('Reading…') : tr('Upload fonts…')}
      </Button>
    </section>

    {#if pending.length}
      <section class="pending" aria-label={tr('Fonts to add')}>
        <h3>{tr('Check the names, then add')}</h3>
        {#each pending as font, i (font.id)}
          <div class="pending-row">
            <label class="family">
              <span class="visually-hidden">{tr('Family name for {0}', font.fileName)}</span>
              <input bind:value={pending[i]!.family} maxlength="80" />
            </label>
            <Select
              label={tr('Weight')}
              hideLabel
              value={String(font.weight ?? 400)}
              options={WEIGHTS}
              onchange={(w) => (pending[i]!.weight = Number(w))}
            />
            <Toggle label={tr('Italic')} checked={!!font.italic} onchange={(v) => (pending[i]!.italic = v)} />
            <IconButton
              icon={X}
              size="sm"
              label={tr('Skip {0}', font.fileName)}
              onclick={() => pending.splice(i, 1)}
            />
          </div>
        {/each}
        <div class="actions">
          <Button variant="primary" onclick={add}>
            {tr('Add {0}', pending.length === 1 ? tr('font') : tr('{0} fonts', pending.length))}
          </Button>
        </div>
      </section>
    {/if}

    {#each FONT_GROUPS as group (group.id)}
      <section>
        <h3>{tx(group.label)}</h3>
        <ul class="fonts">
          {#each BUNDLED_FONTS.filter((f) => f.group === group.id) as font (font.family)}
            <li>
              <span class="sample" style:font-family={fontStack(font.family)}>{font.label}</span>
              <span class="meta">{tx(font.hint ?? '')} · {font.weights.map(weightName).join(', ')}</span>
              <span class="preview" style:font-family={fontStack(font.family)}>{SAMPLE}</span>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
</Modal>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }
  section {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
  }
  h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--color-text-muted);
  }
  .fonts {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .fonts li {
    display: grid;
    grid-template-columns: minmax(120px, auto) 1fr auto;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    background: var(--color-surface-2);
  }
  .sample {
    font-size: var(--text-xl);
    white-space: nowrap;
  }
  .meta {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }
  .preview {
    font-size: var(--text-lg);
    color: var(--color-text-muted);
    white-space: nowrap;
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
  .pending {
    width: 100%;
    padding: var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .pending-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
  }
  .family {
    flex: 1;
  }
  .family input {
    width: 100%;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-2);
    color: var(--color-text);
    font: inherit;
  }
  .family input:focus-visible {
    outline: 2px solid var(--color-focus);
    outline-offset: -1px;
  }
  .actions {
    align-self: flex-end;
  }
</style>
