<script lang="ts">
  import { LOCALES, locale, tr, type Locale } from '@ui/i18n';
  import { Modal, Select } from '../components';
  import { theme, type ThemeName } from '../theme/theme.svelte';
  import { appSettings } from './settingsState.svelte';

  const languages = LOCALES.map((l) => ({ ...l, raw: true }));
  const themes: { value: ThemeName; label: string }[] = [
    { value: 'dark', label: 'Dark theme' },
    { value: 'light', label: 'Light theme' },
    { value: 'contrast', label: 'High contrast' },
  ];
</script>

<Modal bind:open={appSettings.open} title={tr('App settings')} width="420px">
  <div class="stack">
    <div>
      <Select
        label={tr('Language')}
        value={locale.current}
        options={languages}
        onchange={(v) => void locale.set(v as Locale)}
      />
      <p>{tr('Menus, messages, dates and decimal marks. Your comics do not change.')}</p>
    </div>
    <div>
      <Select
        label={tr('Theme')}
        value={theme.current}
        options={themes}
        onchange={(v) => theme.set(v as ThemeName)}
      />
      <p>{tr('High contrast uses black, white and strong borders, with a thicker focus outline.')}</p>
    </div>
  </div>
</Modal>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
  }
  p {
    margin-top: var(--space-3);
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }
</style>
