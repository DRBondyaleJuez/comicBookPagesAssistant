export type ThemeName = 'dark' | 'light' | 'contrast';

const STORAGE_KEY = 'cbpm.theme';

function initialTheme(): ThemeName {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'dark' || saved === 'light' || saved === 'contrast') return saved;
  if (window.matchMedia('(prefers-contrast: more)').matches) return 'contrast';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

class ThemeState {
  current = $state<ThemeName>(initialTheme());

  constructor() {
    this.apply();
  }

  set(theme: ThemeName) {
    this.current = theme;
    localStorage.setItem(STORAGE_KEY, theme);
    this.apply();
  }

  toggle() {
    this.set(this.current === 'light' ? 'dark' : 'light');
  }

  private apply() {
    document.documentElement.dataset.theme = this.current;
  }
}

export const theme = new ThemeState();
